// Explicit local fixture builder. No network, no GitHub and no writes to the collection.
'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { link, fresh, blank, check } = require('./schema.cjs');
const { processImage, edition } = require('./media.cjs');
const root = path.resolve(__dirname, '../..');
const film = require('../../data/perception-films.json').films.find((f) => f.id === 'interstellar');
async function proof(input, dir) {
  check(film?.tmdbId == '157336', '测试片不在收藏中');
  const doc = blank(film.id);
  const sources = [
    ['legendary', 'Legendary', 'Interstellar', 'https://www.legendary.com/film/interstellar/'],
    [
      'time',
      'TIME',
      'Review: Interstellar’s Wonder of Worlds Beyond',
      'https://time.com/3547828/review-interstellar-christopher-nolan/',
      'Richard Corliss',
    ],
    [
      'kino',
      'KinoDobirka',
      'Stills from the film Interstellar',
      'https://kinodobirka.com/en/movies/interstellar/images',
    ],
    [
      'tmdb',
      'TMDB',
      'Interstellar · Backdrops',
      'https://www.themoviedb.org/movie/157336-interstellar/images/backdrops',
    ],
  ];
  doc.sources = sources.map(([id, site, title, url, author = '']) => ({
    ...link(film.id, url),
    id,
    site,
    title,
    author,
    language: 'en',
    date: id === 'time' ? '2014-10-30' : '',
  }));
  const shots = [
    ['tm.jpg', 'tmdb', '雪地里，一名宇航员迎面走来', '雪线之下，人的尺度。'],
    ['12.webp', 'kino', '库珀和墨菲站在玉米地旁', '车门与玉米地之间，父女俩短暂地停下来。'],
    ['15.webp', 'kino', '黑暗中被光照亮的土星环', '一道被拉得很长的弧线。'],
    ['04.webp', 'kino', '队员站在水面，身后是飞船', '水平线接近人的肩膀。'],
    ['14.webp', 'kino', '冰面上有人沿斜坡行走', '脚印很快隐没在冰面的纹路里。'],
    ['08.webp', 'kino', '两名宇航员与机器人眺望冰川', '远处的地平线消失了。'],
    ['leg.jpg', 'legendary', '旋转中的环形飞船', '永恒号。'],
    ['11.webp', 'kino', '黑洞附近的飞船与天体', '光在画面边缘转弯。'],
  ];
  for (const [file, sourceId, alt, caption] of shots) {
    const hash = await processImage(
      dir,
      fs.readFileSync(path.join(input, file)),
      file.endsWith('jpg') ? 'image/jpeg' : 'image/webp',
    );
    doc.media.push({
      id: 'still-' + doc.media.length,
      filmId: film.id,
      hash,
      sourceId,
      alt,
      caption,
      tags: alt,
      spoiler: false,
      verified: false,
      credit: '图片来源 · ' + doc.sources.find((s) => s.id === sourceId).site,
    });
  }
  function b(id, type, heading, body = '', pics = [], sourceIds = [], layout = {}) {
    return {
      ...fresh(type),
      id,
      heading,
      body,
      mediaIds: pics.map((i) => 'still-' + i),
      sourceIds,
      layout,
      mode: 'AI 综合分析',
      author: '',
      origins: { body: 'ai' },
    };
  }
  const cinema=require('./cinema.cjs');
  const analysis=await cinema.analyse(doc.media,dir);
  doc.theme=doc.autoTheme=cinema.constrain({...cinema.direct(analysis),...cinema.defaults,background:'#0c1116',surface:'#131a20',heroTemplate:'monument'});
  doc.blocks = [
    b('cover', 'hero', 'Interstellar', '等一封回信的时间', [2], [], { preset: 'monument' }),
    b(
      'letter',
      'lead',
      '',
      '车窗外的玉米秆迅速后退，舷窗外的星星却纹丝不动。库珀到底离家多远？有时只需一个反打，看看屏幕另一端的脸。',
      [],
      ['time'],
    ),
    b('earth', 'heading', '从车门到地平线', 'The distance from home'),
    b(
      'corn',
      'pair',
      '一块窄得刚好的空地',
      '玉米长到齐肩，叶片在远处合成一条模糊的绿边。车门占去左边一角。库珀和墨菲站在这两样东西之间，谁也没有离开画面。\n\n把视线落在两个人的下巴上，会发现这里已经有了两种相反的运动。大人微微低头，小孩用力仰起脸。只要其中一个人转过身，这条斜线就断了。',
      [1],
      [],
      { balance: '7-5' },
    ),
    b(
      'dust',
      'essay',
      '',
      '在农场这一段，尘土能进屋。它穿过窗缝，落到饭桌、地板和书脊上。家和屋外那片日渐不适宜人居住的土地，连一层玻璃的距离都维持不住。看科幻片，观众通常要花一点时间学习新的地理。在这里，我们先学会看灰。\n\n车窗随后接过了这个任务。从里面望出去，玉米秆沿着车身朝后倒，每一秒都清晰地交代出行进的速度。当飞船的舷窗取代了车窗，星星几乎纹丝不动。两种交通工具里，发动机更有力的那一辆，看上去反倒更难离家。\n\n这种迟缓给离别留出了余地。镜头切回车内，副驾驶的位置还在。车驶过一段路，那个位置依然空着。观众很容易在这点多给的时间里，替一个没有发生的动作留出地方。',
    ),
    b('saturn', 'full', '白色地平线', '积雪吞掉了景深。只有宇航服的暗部还在标明人的位置。', [0]),
    b('measure', 'chapter', '谁的钟走得更快', 'A measure of absence'),
    b(
      'water',
      'pair',
      '一片没有刻度的海',
      '浅水漫过靴子。没有树，没有码头，海面上很难找到一个熟悉的东西，用来估计远方那道灰线的高度。观众只好拿画面里的人去量。\n\n水里的每一步都很费劲。腿要先拔出来，再往前迈，人的动作有了具体的长度。声音却在另一个速度上催促他们。观众逐渐意识到，浪费掉的一步也许会由另一个地方的某个人来支付。',
      [3],
      [],
      { position: 'right', balance: '6-6' },
    ),
    b(
      'messages',
      'text',
      '没有对话的反打',
      '一段通话通常有个小小的空隙。说完一句，停一下，等对方接话。即使隔得很远，只要空隙还在，两个人就仍有机会改变谈话的方向。录像留言把这个机会拿走了。\n\n屏幕里的人说着说着，习惯性地歇一口气。屏幕外的那个人明明有话要说，却只能等下一条开始。影像按次序交付了一家人的生活，接收者始终来不及加入其中。电影在这里让观众和库珀做了同一件事，坐在一张椅子上，任由别人的时间从眼前过去。',
      [],
      ['time'],
    ),
    b('ice', 'collage', '冰面的纹理', '远景里几乎辨不出脚印。切到背影，冰川才重新有了可供比较的尺度。', [4, 5]),
    b(
      'late',
      'spoiler',
      '一只表，两次交接',
      '多年后，墨菲再一次拿起那只表，表针已经可以用来读信。第一次交到她手里时，父亲给了她一件可以用来比较两个人年龄的东西。第二次，她必须自己辨认出，秒针重复的动作里有一句话正等着她。\n\n这个动作也改写了之前那场单向的放映。坐在屏幕前的人只能看完一段已经结束的生活。站在书架前的人却能够把收到的东西写下来，接着做自己的工作。',
    ),
    b('orbit', 'heading', '圆周与切线', 'A study in rotation'),
    b('frames', 'gallery', '', '', [6, 7]),
    b(
      'sound',
      'text',
      '在旋转中听见停顿',
      '飞船在转，画框也在转。只要它们的速度足够接近，舱门就会在画面中央短暂地静止。远方的星球却失去了稳定的位置。盯着门看还是盯着背景看，几乎决定了这一刻的身体感受。\n\n管风琴的长音让这个差别更加明显。音符拖住的那几秒里，画面还在不停地找准角度。直到机械装置咬合，一声短促的撞击才替这一长段动作落下句点。',
    ),
    {
      ...b('notebook', 'notes', '观影手记', '此页留给观影者。校样未收录私人文字。'),
      mode: '人工编辑',
      author: '校样占位',
    },
    { ...b('file', 'facts', '影片档案', '', [], ['legendary']), mode: '官方资料' },
    b(
      'notes',
      'footnotes',
      '图版说明',
      '本期为本地排版校样。正文为 AI 试写，未引用私人手记。图片含影片宣传素材，来源及授权需在发布前逐项核验。',
    ),
    b('sources', 'references', '参考来源'),
  ];
  for (const [name, bytes] of edition(dir, doc, film, true)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  fs.writeFileSync(path.join(dir, 'proof.json'), JSON.stringify(doc), { mode: 0o600 });
}
if (require.main === module)
  proof(process.argv[2], process.argv[3]).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = proof;
