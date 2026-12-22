// window.quill for the Tauri app: the page's only way to reach files, windows and the web.
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open, save } from '@tauri-apps/plugin-dialog';
import { listen } from '@tauri-apps/api/event';

const OPEN_FILTERS = [
  { name: 'Documents', extensions: ['docx', 'doc', 'rtf', 'odt', 'txt', 'md', 'markdown', 'html', 'htm'] },
  { name: 'All Files', extensions: ['*'] },
];
const SAVE_FILTERS = {
  docx: { name: 'Word Document (.docx)', extensions: ['docx'] },
  rtf: { name: 'Rich Text (.rtf)', extensions: ['rtf'] },
  odt: { name: 'OpenDocument Text (.odt)', extensions: ['odt'] },
  txt: { name: 'Plain Text (.txt)', extensions: ['txt'] },
  md: { name: 'Markdown (.md)', extensions: ['md'] },
};
let mine;
const me = () => mine || (mine = getCurrentWebviewWindow());
const bytes = (r) => new Uint8Array(r instanceof ArrayBuffer ? r : (r && r.buffer) ? r.buffer : r || []);

if (!window.quill) window.quill = {
  shell: 'tauri',
  ready: () => invoke('ready'),
  fonts: () => invoke('fonts'),
  setSetting: (key, value) => invoke('set_setting', { key, value }),
  viewState: (st) => invoke('view_state', { page: st.pageFormat, zoom: st.zoom }),
  docState: (st) => invoke('doc_state', { state: { dirty: !!st.dirty, blank: !!st.blank, name: st.name || 'Untitled', path: st.path || null } }),
  async chooseSavePath({ name, ext, dir }) {
    const base = String(name || 'Untitled').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Untitled';
    const filters = [SAVE_FILTERS[ext] || SAVE_FILTERS.docx].concat(Object.keys(SAVE_FILTERS).filter((k) => k !== ext).map((k) => SAVE_FILTERS[k]));
    let p = await save({ title: 'Save As', defaultPath: (dir ? dir + '\\' : '') + `${base}.${ext}`, filters });
    if (!p) return null;
    if (!/\.(docx|rtf|odt|txt|md)$/i.test(p)) p += '.' + ext;
    return p;
  },
  writeFile: (path, data) => invoke('write_file', data, { headers: { path: encodeURIComponent(path) } }),
  readFile: async (path) => bytes(await invoke('read_file', { path })),
  takeBytes: async () => bytes(await invoke('take_bytes')),
  async openDialog() {
    const picked = await open({ title: 'Open', multiple: true, filters: OPEN_FILTERS });
    for (const p of [].concat(picked || [])) await invoke('open_path', { path: typeof p === 'string' ? p : p.path });
  },
  openPath: (path) => invoke('open_path', { path }),
  newWindow: () => invoke('new_doc_window'),
  googleDoc: (link) => invoke('google_doc', { link }),
  requestClose: () => invoke('request_close'),
  closeNow: () => invoke('close_now'),
  openLink: (url) => invoke('open_link', { url }),
  openKeyPage: () => invoke('open_link', { url: 'https://aistudio.google.com/apikey' }),
  clipboardText: () => invoke('clipboard_text'),
  getKey: () => invoke('get_key'),
  setKey: (key) => invoke('set_key', { key }),
  httpPost: (url, headers, body) => invoke('http_post', { url, headers, body }),
  async gectorUrls() {
    const dir = await invoke('gector_dir');
    if (!dir) return null;
    const url = (n) => convertFileSrc(dir.replace(/[\\/]+$/, '') + '\\' + n);
    return { meta: url('meta.json'), labels: url('labels.json'), verbs: url('verbs.json'), vocab: url('vocab.json'), merges: url('merges.txt'), model: url('gector.onnx') };
  },
  on(channel, fn) {
    if (channel === 'command') me().listen('command', (e) => fn(e.payload.cmd, e.payload.arg));
    else if (channel === 'load-doc') me().listen('load-doc', (e) => fn(e.payload));
    else if (channel === 'settings') listen('settings', (e) => fn(e.payload));
  },
  onDrop(fn) {
    getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === 'drop') fn(e.payload.paths || [], e.payload.position);
    });
  },
};
