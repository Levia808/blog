import { paperEditor } from '/js/perception-paper-admin.js';

const select = document.querySelector('#paper-films');
const workspace = document.querySelector('#paper-workspace');
const status = document.querySelector('#proof-status');
const save = document.querySelector('#paper-save');
let current;

async function api(action, id, settings, signal) {
  const response = await fetch('http://127.0.0.1:4198/paper', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ action, id, settings }),
    signal,
  });
  if (!response.ok) throw Error((await response.json()).error);
  return action === 'preview' ? response.blob() : response.json();
}

const editor = paperEditor(workspace, {
  preview: (film, config, _, signal) => api('preview', film.id, config, signal),
  changed: () => {
    save.disabled = false;
    status.textContent = '有未保存的调整。';
  },
});
async function load() {
  const id = select.value;
  workspace.disabled = save.disabled = true;
  editor.cancel();
  if (!id) {
    status.textContent = '没有可用的本地测试海报。';
    return;
  }
  select.disabled = true;
  try {
    const { config } = await api('load', id);
    current = { id, visual: { paperWear: config } };
    await editor.show(current, select.selectedOptions[0].dataset.image);
    status.textContent = '仅保存到本机，不修改正式片单。';
    workspace.disabled = false;
  } catch (error) {
    status.textContent = '无法读取本地校样，请检查 4198 端口的预览服务。' + error.message;
  } finally {
    select.disabled = false;
  }
}
select.onchange = async () => {
  if (!save.disabled && !(await window.BlogDialog.confirm({title:'放弃纸张调整？',confirmText:'放弃修改',danger:true,message:'放弃未保存的纸张调整？'}))) {
    select.value = current.id;
    return;
  }
  load();
};
save.onclick = async () => {
  workspace.disabled = select.disabled = save.disabled = true;
  editor.cancel();
  try {
    await api('save', current.id, current.visual.paperWear);
    status.textContent = '已保存到本机。刷新录像带收藏架即可查看。';
  } catch (error) {
    save.disabled = false;
    status.textContent = '未保存，请重试。' + error.message;
  } finally {
    workspace.disabled = select.disabled = false;
    await editor.show(current, select.selectedOptions[0].dataset.image);
  }
};
load();
