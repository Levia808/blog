'use strict';
const https = require('node:https'),
  dns = require('node:dns/promises');
const ipaddr = require('ipaddr.js');
const { check, web, link } = require('./schema.cjs');
const { Readability } = require('@mozilla/readability');
const { JSDOM } = require('jsdom');
function addressOK(address) {
  const ip = ipaddr.process(address);
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3));
}
async function pin(url, hosts, resolve = dns.lookup) {
  check(web(url), '只允许 HTTPS 公开链接');
  const u = new URL(url);
  check(hosts.includes(u.hostname) && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname), '域名不在已核验白名单');
  const answers = await resolve(u.hostname, { all: true, verbatim: true });
  check(answers.length && answers.every((a) => addressOK(a.address)), '禁止内网或保留地址');
  return { u, ip: answers[0] };
}
// Re-resolve each redirect, then pin the actual connection. Credentials never follow redirects.
async function request(
  url,
  hosts,
  {
    method = 'GET',
    json,
    headers = {},
    signal,
    timeout = 15000,
    max = 1800000,
    redirects = 0,
    accept = ['application/json'],
    agent,
  } = {},
) {
  const deadline = AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]);
  // A trusted CONNECT agent keeps TLS verification for the allowlisted hostname.
  // It is supplied only by the loopback Live preview when local DNS is intercepted.
  let u, ip;
  if (agent) {
    check(web(url), '只允许 HTTPS 公开链接');
    u = new URL(url);
    check(hosts.includes(u.hostname) && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname), '域名不在已核验白名单');
  } else ({ u, ip } = await pin(url, hosts));
  const body = json === undefined ? null : Buffer.from(JSON.stringify(json));
  const response = await new Promise((resolve, reject) => {
    const req = https.request(
      u,
      {
        method,
        agent: agent || false,
        signal: deadline,
        ...(!agent
          ? {
              autoSelectFamily: false,
              family: ip.family,
              lookup: (_, opts, cb) => (opts.all ? cb(null, [ip]) : cb(null, ip.address, ip.family)),
            }
          : {}),
        headers: {
          'User-Agent': 'LeviaJournal/1.0',
          'Accept-Encoding': 'identity',
          Accept: accept.join(', '),
          ...(body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {}),
          ...headers,
        },
      },
      resolve,
    );
    req.on('error', reject);
    req.end(body);
  });
  const status = response.statusCode;
  if (
    redirects > 0 &&
    status >= 300 &&
    status < 400 &&
    response.headers.location &&
    !body &&
    !Object.keys(headers).length
  ) {
    response.destroy();
    return request(new URL(response.headers.location, u).href, hosts, {
      signal: deadline,
      max,
      redirects: redirects - 1,
      accept,
      agent,
    });
  }
  if (status < 200 || status > 299) {
    response.destroy();
    throw Object.assign(new Error('远端请求失败 ' + status), {
      status: 502,
      remote: status,
      retryAfter: Math.max(0,Math.min(120, Number(response.headers['retry-after']) || (Date.parse(response.headers['retry-after'])-Date.now())/1000 || 0)),
    });
  }
  const mime = response.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (
    !accept.includes(mime) ||
    !['identity', undefined].includes(response.headers['content-encoding']) ||
    +response.headers['content-length'] > max
  ) {
    response.destroy();
    check(false, '响应大小、编码或类型不受支持');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response) {
    size += chunk.length;
    if (size > max) {
      response.destroy();
      check(false, '响应过大');
    }
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  return { url: u.href, mime, data, value: mime === 'application/json' ? JSON.parse(data.toString()) : null };
}
const clean = (s) =>
  String(s || '')
    .replace(
      /[^。！\n.]{0,150}(?:ignore (?:all|previous)|system prompt|忽略.{0,6}指令|api[_ -]?key|developer message|<script)[^。！\n.]*/gi,
      '',
    )
    .replace(/[\w.+-]+@[\w.-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
function extract(html, url) {
  const dom = new JSDOM(html, { url });
  try {
    const d = dom.window.document;
    d.querySelectorAll(
      'script,noscript,style,iframe,form,footer,nav,aside,svg,template,object,[hidden],.ad,.advertisement,[aria-hidden=true]',
    ).forEach((n) => n.remove());
    const absolute = (raw) => {
      if (!raw) return '';
      try {
        const u = new URL(raw, url);
        return web(u.href) ? u.href : '';
      } catch {
        return '';
      }
    };
    const canonical = absolute(d.querySelector('link[rel=canonical]')?.href);
    const image = absolute(d.querySelector('meta[property="og:image"]')?.content);
    const license = absolute(d.querySelector('[rel=license]')?.href);
    const date = d.querySelector('time')?.dateTime;
    const language = d.documentElement.lang;
    const article = new Readability(d, { maxElemsToParse: 25000 }).parse();
    const summary = clean(article?.textContent || article?.excerpt).slice(0, 2400);
    check(summary.length >= 40, '未能解析可用正文，请手动录入');
    return {
      title: clean(article.title).slice(0, 512),
      author: clean(article.byline).slice(0, 160),
      summary,
      site: clean(article.siteName || new URL(url).hostname),
      date: clean(article.publishedTime || date),
      canonical,
      language: clean(language).slice(0, 30),
      image,
      license,
      fetched: new Date().toISOString(),
    };
  } finally {
    dom.window.close();
  }
}
async function inspect(source, config, signal) {
  check(source.rights.research && source.license && source.enabled, '请先确认研究许可及范围');
  const res = await request(source.url, config.sources, { signal, accept: ['text/html'], redirects: 3 });
  return { ...source, ...extract(res.data.toString(), res.url), license: source.license, verified: false };
}
function unique(items) {
  const keys = new Set();
  return items.filter((s) => {
    if (!web(s.url)) return false;
    const u = new URL(web(s.canonical) ? s.canonical : s.url);
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^ref$/.test(k)) u.searchParams.delete(k);
    const ids = [
      u.origin + u.pathname.replace(/\/$/, '') + u.search,
      s.title?.trim().toLowerCase(),
      s.summary?.slice(0, 120),
    ].filter(Boolean);
    if (ids.some((k) => keys.has(k))) return false;
    ids.forEach((k) => keys.add(k));
    return true;
  });
}
async function search(film, options, config, signal, fetcher = request) {
  if (!config.search || !options.search || !config.sources.length) return [];
  const out = [];
  for (const language of ['zh', 'en'].slice(0, options.search)) {
    const url = new URL(config.search);
    const q = [
      language === 'zh' ? film.title : film.originalTitle,
      film.director[0],
      film.year,
      options.theme,
      options.poster?'poster':language === 'zh' ? '影评' : 'film review',
      config.sources.map((s) => 'site:' + s).join(' OR '),
    ].join(' ');
    url.searchParams.set('q', q);
    url.searchParams.set('format', 'json');
    url.searchParams.set('language', language);
    const { value } = await fetcher(url.href, [url.hostname], { signal });
    for (const r of value.results || []) {
      if (web(r.url) && config.sources.includes(new URL(r.url).hostname))
        out.push({
          ...link(film.id, r.url),
          site: new URL(r.url).hostname,
          title: clean(r.title).slice(0, 512),
          language,
        });
    }
  }
  return unique(out).slice(0, options.search);
}
module.exports = { pin, request, extract, inspect, clean, unique, search };
