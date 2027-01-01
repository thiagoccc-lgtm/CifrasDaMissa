// ================= Cifras da Missa =================
pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';

const DEFAULT_CATS = ['Entrada', 'Ato Penitencial', 'Glória', 'Salmo', 'Aclamação', 'Ofertório',
  'Santo', 'Cordeiro', 'Comunhão', 'Ação de Graças', 'Final', 'Mariano', 'Outros'];
const DEFAULT_MOMENTS = ['Entrada', 'Ato Penitencial', 'Glória', 'Salmo', 'Aclamação', 'Ofertório',
  'Santo', 'Cordeiro', 'Comunhão', 'Ação de Graças', 'Final'];

const DEFAULT_GENRES = ['Sertanejo', 'MPB', 'Rock', 'Pop', 'Pagode / Samba', 'Gospel', 'Internacional', 'Outros'];
const LABELS = {
  cat: { item: 'cântico', items: 'cânticos', Item: 'Cântico', Items: 'Cânticos', set: 'missa', Set: 'Missa', Sets: 'Missas',
         group: 'momento', Group: 'Momento', Groups: 'Momentos', newSet: 'Nova missa', none: 'sem momento', None: 'Sem momento',
         catKey: 'categories', addGroup: 'Adicionar outro momento' },
  pop: { item: 'música', items: 'músicas', Item: 'Música', Items: 'Músicas', set: 'repertório', Set: 'Repertório', Sets: 'Repertórios',
         group: 'gênero', Group: 'Gênero', Groups: 'Gêneros', newSet: 'Novo repertório', none: 'sem gênero', None: 'Sem gênero',
         catKey: 'genres', addGroup: 'Adicionar bloco' },
};
let L = LABELS.cat;
const isPop = () => state.lib === 'pop';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const Bridge = window.AndroidBridge || null;   // existe só dentro do app Android

const state = {
  lib: 'cat', groupBy: 'cat',   // 'cat' = gênero/momento, 'artist' = artista
  songs: [], masses: [], cats: [],
  filterCat: null, search: '',
  mass: null,           // missa aberta no editor
  play: null,           // {seq:[{songId,moment}], i, from}
  zoom: 1, night: false,
};

// ---------------- utilidades ----------------
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
function song(id) { return state.songs.find(s => s.id === id); }
function sortByTitle(a, b) { return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' }); }
function norm(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function isTxtFile(f) { return /\.txt$/i.test(f.name) || f.type === 'text/plain'; }
async function readTxt(f) {
  const buf = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, ''); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }   // arquivos antigos do Windows
}
function titleFromFile(name) {
  return name.replace(/\.(pdf|txt)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function todayISO() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
function nextSundayISO() {
  const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10);
}
function fmtDate(iso) {
  if (!iso) return 'Sem data';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

// ---------------- modal genérico ----------------
function modal(title, bodyHTML, actions) {
  $('#mTitulo').textContent = title;
  $('#mCorpo').innerHTML = bodyHTML;
  const box = $('#mAcoes'); box.innerHTML = '';
  actions.forEach(a => {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || ''); b.textContent = a.label;
    b.onclick = async () => { const keep = a.onClick ? await a.onClick() : false; if (keep !== true) closeModal(); };
    box.appendChild(b);
  });
  $('#modal').classList.add('show');
}
function closeModal() { $('#modal').classList.remove('show'); }
function confirmBox(title, msg, okLabel = 'Excluir') {
  return new Promise(res => modal(title, `<p>${esc(msg)}</p>`, [
    { label: 'Cancelar', onClick: () => res(false) },
    { label: okLabel, cls: 'primary', onClick: () => res(true) },
  ]));
}
function catChecks(selected, name = 'cat') {
  return `<div class="checks">${state.cats.map(c =>
    `<label class="check"><input type="checkbox" name="${name}" value="${esc(c)}" ${selected.includes(c) ? 'checked' : ''}>${esc(c)}</label>`
  ).join('')}</div>`;
}
function checkedVals(name) { return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(i => i.value); }

// ---------------- carregar ----------------
async function load() {
  await DB.open();
  state.zoom = (await DB.get('meta', 'zoom')) || 1;
  state.night = !!(await DB.get('meta', 'night'));
  show('home');
}

// ---------------- escolher biblioteca (católica / outras) ----------------
async function enterLib(lib) {
  state.lib = lib; L = LABELS[lib];
  state.filterCat = null; state.search = ''; state.groupBy = 'cat'; $('#busca').value = '';
  state.songs = (await DB.all('songs')).filter(s => (s.lib || 'cat') === lib).sort(sortByTitle);
  state.masses = (await DB.all('masses')).filter(m => (m.lib || 'cat') === lib);
  state.cats = (await DB.get('meta', L.catKey)) || (lib === 'pop' ? DEFAULT_GENRES : DEFAULT_CATS).slice();
  document.body.classList.toggle('pop', lib === 'pop');
  $('#brandImg').style.display = lib === 'pop' ? 'none' : '';
  $('#brandIcon').style.display = lib === 'pop' ? '' : 'none';
  $('#brandTitle').textContent = lib === 'pop' ? 'Minhas Músicas' : 'Cifras da Missa';
  $('#brandSub').textContent = lib === 'pop' ? 'Cifras e repertórios' : 'Paróquia São Sebastião';
  $('.tab[data-tab=missas]').textContent = L.Sets;
  $('.tab[data-tab=canticos]').textContent = L.Items;
  $('#btnNovaMissa').textContent = '＋ ' + L.newSet;
  $('#btnLimpar').textContent = `🧹 Limpar ${L.set}s passad${lib === 'pop' ? 'o' : 'a'}s`;
  $('#btnCategorias').textContent = '⚙ ' + L.Groups;
  $('#busca').placeholder = lib === 'pop' ? 'Buscar música ou artista…' : 'Buscar cântico…';
  $('#edNome').placeholder = lib === 'pop' ? 'Nome do repertório (ex.: Aniversário da Alice)' : 'Nome da missa (ex.: 2º Domingo do Advento)';
  $('#edAddMomento').textContent = '＋ ' + L.addGroup;
  $('#edDuplicar').textContent = `⧉ Duplicar ${L.set}`;
  $('#edExcluir').textContent = `🗑 Excluir ${L.set}`;
  document.querySelectorAll('.tab').forEach((x, i) => x.classList.toggle('active', i === 0));
  document.querySelectorAll('.tabpane').forEach((x, i) => x.classList.toggle('active', i === 0));
  renderAll(); show('main');
}
$('#homeCat').onclick = () => enterLib('cat');
$('#homePop').onclick = () => enterLib('pop');
$('#btnTrocar').onclick = () => show('home');
function renderAll() { renderMasses(); renderChips(); renderSongs(); }

// ---------------- abas ----------------
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
  document.querySelectorAll('.tabpane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + t.dataset.tab));
});

// ================= CÂNTICOS =================
function artists() { return [...new Set(state.songs.map(s => s.artist).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')); }
function renderChips() {
  const toggle = isPop() ? `<div class="groupby">
      <button class="chip ${state.groupBy === 'cat' ? 'on' : ''}" data-g="cat">Por gênero</button>
      <button class="chip ${state.groupBy === 'artist' ? 'on' : ''}" data-g="artist">Por artista</button></div>` : '';
  if (isPop() && state.groupBy === 'artist') {
    const cnt = {}; state.songs.forEach(s => { const a = s.artist || '__none'; cnt[a] = (cnt[a] || 0) + 1; });
    const chips = [{ k: null, label: 'Todos', n: state.songs.length }, ...artists().map(a => ({ k: a, label: a, n: cnt[a] }))];
    if (cnt.__none) chips.push({ k: '__none', label: 'Sem artista', n: cnt.__none });
    $('#chips').innerHTML = toggle + chips.map(c =>
      `<button class="chip ${state.filterCat === c.k ? 'on' : ''}" data-k="${esc(c.k ?? '')}">${esc(c.label)}<span class="n">${c.n}</span></button>`).join('');
    bindChips(); return;
  }
  const counts = {};
  state.songs.forEach(s => (s.cats.length ? s.cats : ['__none']).forEach(c => counts[c] = (counts[c] || 0) + 1));
  const chips = [{ k: null, label: 'Todos', n: state.songs.length },
    ...state.cats.map(c => ({ k: c, label: c, n: counts[c] || 0 }))];
  if (counts.__none) chips.push({ k: '__none', label: L.None, n: counts.__none });
  $('#chips').innerHTML = toggle + chips.map(c =>
    `<button class="chip ${state.filterCat === c.k ? 'on' : ''}" data-k="${esc(c.k ?? '')}">${esc(c.label)}<span class="n">${c.n}</span></button>`).join('');
  bindChips();
}
function bindChips() {
  $('#chips').querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    state.filterCat = b.dataset.k || null; renderChips(); renderSongs();
  });
  $('#chips').querySelectorAll('[data-g]').forEach(b => b.onclick = () => {
    state.groupBy = b.dataset.g; state.filterCat = null; renderChips(); renderSongs();
  });
}
function filteredSongs() {
  const q = norm(state.search);
  return state.songs.filter(s => {
    if (isPop() && state.groupBy === 'artist') {
      if (state.filterCat === '__none' && s.artist) return false;
      if (state.filterCat && state.filterCat !== '__none' && s.artist !== state.filterCat) return false;
      return !q || norm(s.title + ' ' + (s.artist || '')).includes(q);
    }
    if (state.filterCat === '__none' && s.cats.length) return false;
    if (state.filterCat && state.filterCat !== '__none' && !s.cats.includes(state.filterCat)) return false;
    return !q || norm(s.title + ' ' + (s.artist || '')).includes(q);
  });
}
function renderSongs() {
  const list = filteredSongs();
  if (!state.songs.length) {
    $('#listaCanticos').innerHTML = `<div class="empty">Nenhum${isPop() ? 'a' : ''} ${L.item} ainda.<br>Toque em <b>＋ Importar cifras</b> e escolha os arquivos PDF ou TXT do seu tablet.<br>Você pode selecionar vários arquivos de uma vez.</div>`;
    return;
  }
  if (!list.length) { $('#listaCanticos').innerHTML = `<div class="empty">Nada encontrado.</div>`; return; }
  $('#listaCanticos').innerHTML = list.map(s => `
    <div class="row" data-id="${s.id}">
      <div class="info">
        <div class="t">${esc(s.title)}${s.type === 'txt' ? ' <span class="tag txt">TXT</span>' : ''}</div>
        ${s.artist ? `<div class="artist">${esc(s.artist)}</div>` : ''}
        <div class="tags">${s.cats.length ? s.cats.map(c => `<span class="tag">${esc(c)}</span>`).join('') : `<span class="tag none">${L.none}</span>`}</div>
      </div>
      <button class="icon-btn" data-a="ver" title="Ver">👁</button>
      <button class="icon-btn" data-a="edit" title="Editar">✎</button>
    </div>`).join('');
  $('#listaCanticos').querySelectorAll('.row').forEach(r => {
    const id = r.dataset.id;
    r.querySelector('[data-a=ver]').onclick = () => startPlayer([{ songId: id, moment: '' }], 0, 'main');
    r.querySelector('[data-a=edit]').onclick = () => editSong(id);
    r.querySelector('.info').onclick = () => editSong(id);
  });
}
$('#busca').oninput = (e) => { state.search = e.target.value; renderSongs(); };

// ----- importar -----
$('#btnImportar').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = async (e) => {
  const files = [...e.target.files].filter(f => /\.(pdf|txt)$/i.test(f.name) || f.type === 'application/pdf' || f.type === 'text/plain');
  e.target.value = '';
  if (!files.length) return;
  const byArtist = isPop() && state.groupBy === 'artist';
  const preset = !byArtist && state.filterCat && state.filterCat !== '__none' ? [state.filterCat] : [];
  const presetArtist = byArtist && state.filterCat && state.filterCat !== '__none' ? state.filterCat : '';
  modal(`Importar ${files.length} ${files.length > 1 ? L.items : L.item}`,
    (isPop()
    ? `<div class="field"><label>Artista (opcional)</label>
         <input type="text" id="impArtist" list="artistList" value="${esc(presetArtist)}" placeholder="Deixe em branco se o arquivo se chama &quot;Artista - Música.pdf&quot;">
         <datalist id="artistList">${artists().map(a => `<option value="${esc(a)}">`).join('')}</datalist></div>
       <p class="hint">Gênero (pode marcar mais de um, ou nenhum):</p>
       ${catChecks(preset, 'imp')}`
    : `<p class="hint">Em qual momento da missa ${files.length > 1 ? 'esses cânticos entram' : 'esse cântico entra'}? Pode marcar mais de um — e dá para mudar depois.</p>
     ${catChecks(preset, 'imp')}`) +
    `<p class="hint">${files.slice(0, 6).map(f => esc(titleFromFile(f.name))).join(' · ')}${files.length > 6 ? ` · e mais ${files.length - 6}` : ''}</p>`,
    [{ label: 'Cancelar' },
     { label: 'Importar', cls: 'primary', onClick: async () => {
        const cats = checkedVals('imp');
        const artistIn = isPop() ? $('#impArtist').value.trim() : '';
        closeModal(); toast('Importando…');
        let added = 0, skipped = 0;
        for (const f of files) {
          let title = titleFromFile(f.name), artist = artistIn;
          // "Artista - Música.pdf" → separa automaticamente
          if (isPop() && !artist && title.includes(' - ')) {
            const i = title.indexOf(' - '); artist = title.slice(0, i).trim(); title = title.slice(i + 3).trim();
          }
          if (state.songs.some(s => s.title === title && s.size === f.size)) { skipped++; continue; }
          const txt = isTxtFile(f);
          const buf = txt ? await readTxt(f) : await f.arrayBuffer();
          const s = { id: uid(), title, cats: cats.slice(), size: f.size, createdAt: Date.now(), lib: state.lib, type: txt ? 'txt' : 'pdf' };
          if (isPop()) s.artist = artist;
          await DB.put('pdfs', buf, s.id);
          await DB.put('songs', s);
          state.songs.push(s); added++;
        }
        state.songs.sort(sortByTitle); renderChips(); renderSongs();
        toast(`${added} ${L.item}(s) importad${isPop() ? 'a' : 'o'}(s)` + (skipped ? ` · ${skipped} já existia(m)` : ''));
      } }]);
};

// ----- editar cântico -----
function editSong(id) {
  const s = song(id);
  modal(`Editar ${L.item}`,
    `<div class="field"><label>Nome</label><input type="text" id="esTitle" value="${esc(s.title)}"></div>
     ${isPop() ? `<div class="field"><label>Artista</label><input type="text" id="esArtist" list="artistList2" value="${esc(s.artist || '')}">
       <datalist id="artistList2">${artists().map(a => `<option value="${esc(a)}">`).join('')}</datalist></div>` : ''}
     <label class="hint">${isPop() ? 'Gêneros' : 'Momentos da missa'}</label>${catChecks(s.cats, 'es')}`,
    [{ label: '🗑 Excluir', cls: 'danger', onClick: async () => {
        const usedIn = state.masses.filter(m => m.moments.some(mo => mo.songs.includes(id)));
        const ok = await confirmBox(`Excluir ${L.item}?`, `"${s.title}" sai do app` +
          (usedIn.length ? ` e de ${usedIn.length} ${L.set}(s).` : '.') + ' O PDF original no seu tablet não é apagado.');
        if (!ok) return;
        await DB.del('songs', id); await DB.del('pdfs', id);
        state.songs = state.songs.filter(x => x.id !== id);
        for (const m of usedIn) { m.moments.forEach(mo => mo.songs = mo.songs.filter(x => x !== id)); await DB.put('masses', m); }
        renderAll(); toast(`${L.Item} excluíd${isPop() ? 'a' : 'o'}`);
      } },
     { label: 'Cancelar' },
     { label: 'Salvar', cls: 'primary', onClick: async () => {
        s.title = $('#esTitle').value.trim() || s.title; s.cats = checkedVals('es');
        if (isPop()) s.artist = $('#esArtist').value.trim();
        await DB.put('songs', s); state.songs.sort(sortByTitle); renderAll();
      } }]);
}

// ----- momentos (categorias) -----
$('#btnCategorias').onclick = () => {
  let cats = state.cats.map(c => ({ old: c, name: c }));
  const draw = () => {
    $('#mCorpo').innerHTML = `<p class="hint">${isPop() ? 'Renomeie, reordene ou crie novos gêneros (ex.: "Forró", "Infantil", "Festa").' : 'Renomeie, reordene ou crie novos momentos (ex.: "Mariano", "Natal", "Quaresma").'}</p>` +
      cats.map((c, i) => `<div class="cat-row">
        <input type="text" data-i="${i}" value="${esc(c.name)}">
        <button class="icon-btn" data-up="${i}">↑</button>
        <button class="icon-btn" data-rm="${i}">✕</button></div>`).join('') +
      `<button class="btn small" id="catAdd">＋ Novo ${L.group}</button>`;
    $('#mCorpo').querySelectorAll('input').forEach(inp => inp.oninput = () => cats[+inp.dataset.i].name = inp.value);
    $('#mCorpo').querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
      const i = +b.dataset.up; if (i > 0) { [cats[i - 1], cats[i]] = [cats[i], cats[i - 1]]; draw(); } });
    $('#mCorpo').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { cats.splice(+b.dataset.rm, 1); draw(); });
    $('#catAdd').onclick = () => { cats.push({ old: null, name: '' }); draw(); $('#mCorpo').querySelector('input:last-of-type'); };
  };
  modal(isPop() ? 'Gêneros' : 'Momentos da missa', '', [
    { label: 'Cancelar' },
    { label: 'Salvar', cls: 'primary', onClick: async () => {
      cats = cats.map(c => ({ ...c, name: c.name.trim() })).filter(c => c.name);
      const names = [...new Set(cats.map(c => c.name))];
      const renames = {}; cats.forEach(c => { if (c.old && c.old !== c.name) renames[c.old] = c.name; });
      for (const s of state.songs) {
        const nc = [...new Set(s.cats.map(c => renames[c] || c).filter(c => names.includes(c)))];
        if (nc.join('|') !== s.cats.join('|')) { s.cats = nc; await DB.put('songs', s); }
      }
      for (const m of state.masses) {
        let ch = false; m.moments.forEach(mo => { if (renames[mo.name]) { mo.name = renames[mo.name]; ch = true; } });
        if (ch) await DB.put('masses', m);
      }
      state.cats = names; await DB.put('meta', names, L.catKey);
      if (state.filterCat && !names.includes(state.filterCat)) state.filterCat = null;
      renderAll();
    } }]);
  draw();
};

// ================= MISSAS =================
function massCount(m) { return m.moments.reduce((n, mo) => n + mo.songs.length, 0); }
function renderMasses() {
  const today = todayISO();
  const up = state.masses.filter(m => (m.date || '') >= today).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const past = state.masses.filter(m => (m.date || '') < today).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const all = [...up, ...past];
  $('#btnLimpar').style.display = past.length ? '' : 'none';
  if (!all.length) {
    $('#listaMissas').innerHTML = `<div class="empty">Nenhum${isPop() ? '' : 'a'} ${L.set} montad${isPop() ? 'o' : 'a'}.<br>Primeiro importe suas cifras na aba <b>${L.Items}</b>,<br>depois toque em <b>＋ ${L.newSet}</b>.</div>`;
    return;
  }
  $('#listaMissas').innerHTML = all.map(m => `
    <div class="card ${(m.date || '') < today ? 'past' : ''}" data-id="${m.id}">
      <div class="d">${esc(fmtDate(m.date))}</div>
      <div class="t">${esc(m.name || L.Set)}</div>
      <div class="s">${massCount(m)} ${L.item}(s)</div>
      <div class="acts">
        <button class="icon-btn" data-a="del" title="Excluir">🗑</button>
        <button class="btn" data-a="edit">✎ Editar</button>
        <button class="btn primary" data-a="play">▶ Tocar</button>
      </div>
    </div>`).join('');
  $('#listaMissas').querySelectorAll('.card').forEach(c => {
    const m = state.masses.find(x => x.id === c.dataset.id);
    c.querySelector('[data-a=edit]').onclick = () => openEditor(m);
    c.querySelector('[data-a=play]').onclick = () => playMass(m, 'main');
    c.querySelector('[data-a=del]').onclick = () => deleteMass(m);
  });
}

$('#btnNovaMissa').onclick = async () => {
  const m = { id: uid(), name: '', date: isPop() ? todayISO() : nextSundayISO(), lib: state.lib,
    moments: DEFAULT_MOMENTS.filter(x => state.cats.includes(x)).map(name => ({ name, songs: [] })), createdAt: Date.now() };
  if (isPop()) m.moments = [{ name: 'Músicas', songs: [] }];
  else if (!m.moments.length) m.moments = state.cats.slice(0, 8).map(name => ({ name, songs: [] }));
  state.masses.push(m); await DB.put('masses', m);
  openEditor(m); setTimeout(() => $('#edNome').focus(), 50);
};

function show(screen) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === screen)); }

function openEditor(m) {
  state.mass = m;
  $('#edNome').value = m.name || ''; $('#edData').value = m.date || '';
  renderEditor(); show('editor');
}
async function saveMass() { await DB.put('masses', state.mass); }
$('#edNome').oninput = (e) => { state.mass.name = e.target.value; saveMass(); };
$('#edData').onchange = (e) => { state.mass.date = e.target.value; saveMass(); };
$('#edVoltar').onclick = () => { state.mass = null; renderMasses(); show('main'); };
$('#edTocar').onclick = () => playMass(state.mass, 'editor');

function renderEditor() {
  const m = state.mass;
  $('#edMomentos').innerHTML = m.moments.map((mo, mi) => `
    <div class="moment">
      <div class="moment-h">
        <span class="mt">${esc(mo.name)}</span>
        <button class="btn small" data-add="${mi}">＋ ${L.Item}</button>
        <button class="icon-btn" data-mup="${mi}" title="Subir momento">↑</button>
        <button class="icon-btn" data-mrm="${mi}" title="Remover momento">✕</button>
      </div>
      <div class="moment-items">
        ${mo.songs.length ? mo.songs.map((sid, si) => {
          const s = song(sid);
          return `<div class="mitem">
            <span class="num">${si + 1}</span>
            <span class="t">${esc(s ? s.title : `(${L.item} removid${isPop() ? 'a' : 'o'})`)}</span>
            <button class="icon-btn" data-ver="${mi}:${si}">👁</button>
            <button class="icon-btn" data-up="${mi}:${si}">↑</button>
            <button class="icon-btn" data-dn="${mi}:${si}">↓</button>
            <button class="icon-btn" data-rm="${mi}:${si}">✕</button></div>`;
        }).join('') : `<div class="mempty">Vazio — toque em ＋ ${L.Item}</div>`}
      </div>
    </div>`).join('');
  const box = $('#edMomentos');
  const pair = (v) => v.split(':').map(Number);
  box.querySelectorAll('[data-add]').forEach(b => b.onclick = () => pickSongs(+b.dataset.add));
  box.querySelectorAll('[data-mup]').forEach(b => b.onclick = () => {
    const i = +b.dataset.mup; if (i > 0) { [m.moments[i - 1], m.moments[i]] = [m.moments[i], m.moments[i - 1]]; saveMass(); renderEditor(); } });
  box.querySelectorAll('[data-mrm]').forEach(b => b.onclick = async () => {
    const mo = m.moments[+b.dataset.mrm];
    if (mo.songs.length && !(await confirmBox('Remover?', `"${mo.name}" e ${isPop() ? 'suas músicas saem deste repertório' : 'seus cânticos saem desta missa'}.`, 'Remover'))) return;
    m.moments.splice(+b.dataset.mrm, 1); saveMass(); renderEditor(); });
  box.querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
    const [mi, si] = pair(b.dataset.up); const a = m.moments[mi].songs;
    if (si > 0) [a[si - 1], a[si]] = [a[si], a[si - 1]];
    else if (mi > 0) { m.moments[mi - 1].songs.push(a.splice(si, 1)[0]); }
    saveMass(); renderEditor(); });
  box.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => {
    const [mi, si] = pair(b.dataset.dn); const a = m.moments[mi].songs;
    if (si < a.length - 1) [a[si + 1], a[si]] = [a[si], a[si + 1]];
    else if (mi < m.moments.length - 1) { m.moments[mi + 1].songs.unshift(a.splice(si, 1)[0]); }
    saveMass(); renderEditor(); });
  box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    const [mi, si] = pair(b.dataset.rm); m.moments[mi].songs.splice(si, 1); saveMass(); renderEditor(); });
  box.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => {
    const [mi, si] = pair(b.dataset.ver); const seq = massSeq(m);
    const idx = seq.findIndex(x => x.mi === mi && x.si === si); startPlayer(seq, Math.max(0, idx), 'editor'); });
}

function pickSongs(mi) {
  const mo = state.mass.moments[mi];
  const sel = new Set();
  // pasta atual: a do próprio momento (se existir e tiver cânticos) ou "Todas"
  let cur = state.songs.some(s => s.cats.includes(mo.name)) ? mo.name : '__all';
  let q = '';
  const folderName = (c) => c === '__all' ? 'Todas as pastas' : c.startsWith('@') ? '🎤 ' + c.slice(1) : c;
  const draw = () => {
    const nq = norm(q);
    // com busca digitada, procura em todas as pastas
    const inFolder = (s) => cur === '__all' || (cur.startsWith('@') ? s.artist === cur.slice(1) : s.cats.includes(cur));
    const list = state.songs.filter(s => nq ? norm(s.title + ' ' + (s.artist || '')).includes(nq) : inFolder(s));
    $('#pkPasta').innerHTML = nq ? `🔎 Buscando em todas as pastas` : `📁 Pasta: <b>${esc(folderName(cur))}</b>`;
    $('#pkList').innerHTML = (list.length ? list.map(s => `
      <button class="pick ${sel.has(s.id) ? 'sel' : ''}" data-id="${s.id}">
        <span class="t">${esc(s.title)}${s.artist ? ` <small class="artist">— ${esc(s.artist)}</small>` : ''}</span>
        ${(cur === '__all' || nq) && s.cats.length ? `<span class="tag">${esc(s.cats.join(', '))}</span>` : ''}
        ${mo.songs.includes(s.id) ? `<span class="tag">já ${isPop() ? 'no repertório' : 'na missa'}</span>` : ''}
        <span>${sel.has(s.id) ? '✔' : ''}</span></button>`).join('')
      : `<div class="empty">Nada nesta pasta.</div>`) +
      `<div class="pk-outras">
         <div class="hint">📁 Escolher de outra pasta:</div>
         <div class="chips">${[...state.cats, '__all'].map(c => {
            const n = c === '__all' ? state.songs.length : state.songs.filter(s => s.cats.includes(c)).length;
            return `<button class="chip ${c === cur && !nq ? 'on' : ''}" data-f="${esc(c)}">${esc(c === '__all' ? 'Todas' : c)}<span class="n">${n}</span></button>`;
          }).join('')}</div>
         ${isPop() && artists().length ? `<div class="hint" style="margin-top:12px">🎤 Por artista:</div>
         <div class="chips">${artists().map(a => `<button class="chip ${'@' + a === cur && !nq ? 'on' : ''}" data-f="@${esc(a)}">${esc(a)}<span class="n">${state.songs.filter(s => s.artist === a).length}</span></button>`).join('')}</div>` : ''}
       </div>`;
    $('#pkSel').textContent = sel.size ? `${sel.size} selecionado(s) — você pode trocar de pasta e continuar marcando` : '';
    $('#pkList').querySelectorAll('.pick').forEach(b => b.onclick = () => {
      sel.has(b.dataset.id) ? sel.delete(b.dataset.id) : sel.add(b.dataset.id); draw(); });
    $('#pkList').querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
      cur = b.dataset.f; q = ''; $('#pkBusca').value = ''; draw(); $('#mCorpo').scrollTop = 0; });
  };
  modal(`${mo.name} — escolher ${L.items}`,
    `<input type="search" id="pkBusca" placeholder="Buscar em todas as pastas…" style="width:100%">
     <div class="pk-pasta" id="pkPasta"></div>
     <div class="hint" id="pkSel"></div>
     <div id="pkList" class="pick-list"></div>`,
    [{ label: 'Cancelar' },
     { label: 'Adicionar', cls: 'primary', onClick: () => {
        mo.songs.push(...sel); saveMass(); renderEditor(); } }]);   // na ordem em que foram tocados
  $('#pkBusca').oninput = (e) => { q = e.target.value; draw(); };
  draw();
}

$('#edAddMomento').onclick = () => {
  const used = state.mass.moments.map(m => m.name);
  const opts = isPop() ? [] : state.cats.filter(c => !used.includes(c));
  modal(isPop() ? 'Adicionar bloco' : 'Adicionar momento',
    `<div class="pick-list">${opts.map(c => `<button class="pick" data-c="${esc(c)}"><span class="t">${esc(c)}</span></button>`).join('')}</div>
     <div class="field" style="margin-top:12px"><label>${isPop() ? 'Nome do bloco' : '…ou digite outro nome'}</label><input type="text" id="amNome" placeholder="${isPop() ? 'ex.: Abertura, Parte lenta, Encerramento' : 'ex.: Homenagem a Nossa Senhora'}"></div>`,
    [{ label: 'Cancelar' },
     { label: 'Adicionar', cls: 'primary', onClick: () => {
        const n = $('#amNome').value.trim(); if (!n) return true;
        state.mass.moments.push({ name: n, songs: [] }); saveMass(); renderEditor(); } }]);
  $('#mCorpo').querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    const name = b.dataset.c;
    const pos = state.cats.indexOf(name);
    // insere respeitando a ordem dos momentos
    let at = state.mass.moments.findIndex(mo => state.cats.indexOf(mo.name) > pos);
    if (at < 0) at = state.mass.moments.length;
    state.mass.moments.splice(at, 0, { name, songs: [] }); saveMass(); renderEditor(); closeModal();
  });
};
$('#edDuplicar').onclick = async () => {
  const src = state.mass;
  const m = { ...JSON.parse(JSON.stringify(src)), id: uid(), name: (src.name || L.Set) + ' (cópia)', date: isPop() ? todayISO() : nextSundayISO(), createdAt: Date.now(), lib: state.lib };
  state.masses.push(m); await DB.put('masses', m); openEditor(m); toast(`${L.Set} duplicad${isPop() ? 'o' : 'a'} — ajuste o nome e a data`);
};
async function deleteMass(m) {
  const quando = m.date ? ` (${fmtDate(m.date)})` : '';
  if (!(await confirmBox(`Excluir ${L.set}?`, `"${m.name || L.Set}"${quando} será apagad${isPop() ? 'o' : 'a'}. As ${isPop() ? 'músicas' : 'cifras'} continuam na biblioteca.`))) return false;
  await DB.del('masses', m.id);
  state.masses = state.masses.filter(x => x.id !== m.id);
  renderMasses(); toast(`${L.Set} excluíd${isPop() ? 'o' : 'a'}`);
  return true;
}
async function deleteFromEditor() {
  if (await deleteMass(state.mass)) { state.mass = null; show('main'); }
}
$('#edExcluir').onclick = deleteFromEditor;
$('#edExcluirTopo').onclick = deleteFromEditor;
$('#btnLimpar').onclick = async () => {
  const today = todayISO();
  const past = state.masses.filter(m => (m.date || '') < today);
  if (!past.length) return;
  if (!(await confirmBox('Limpar histórico?', `${past.length} ${L.set}(s) com data anterior a hoje serão apagad${isPop() ? 'o' : 'a'}s. As cifras continuam na biblioteca.`, 'Limpar'))) return;
  for (const m of past) await DB.del('masses', m.id);
  state.masses = state.masses.filter(m => !past.includes(m));
  renderMasses(); toast(`${past.length} ${L.set}(s) apagad${isPop() ? 'o' : 'a'}(s)`);
};

// ================= MODO TOCAR =================
function massSeq(m) {
  const seq = [];
  m.moments.forEach((mo, mi) => mo.songs.forEach((songId, si) => { if (song(songId)) seq.push({ songId, moment: mo.name, mi, si }); }));
  return seq;
}
function playMass(m, from) {
  const seq = massSeq(m);
  if (!seq.length) { toast(`Ainda não há ${L.items} aqui`); return; }
  startPlayer(seq, 0, from, m.name);
}
function startPlayer(seq, i, from, title) {
  state.play = { seq, i, from, title, token: 0, docs: {} };
  $('#player').classList.toggle('noite', state.night);
  show('player');
  if (Bridge) { try { Bridge.setPlaying(true); } catch (e) {} }
  renderDrawer(); loadCurrent();
}
function stopPlayer() {
  if (!state.play) return;
  Object.values(state.play.docs).forEach(p => p.then(d => d.destroy()).catch(() => {}));
  const from = state.play.from; state.play = null;
  $('#plPages').innerHTML = ''; $('#plDrawer').classList.remove('open');
  if (Bridge) { try { Bridge.setPlaying(false); } catch (e) {} }
  if (from === 'editor' && state.mass) { renderEditor(); show('editor'); } else { renderAll(); show('main'); }
}
function getDoc(songId) {
  const P = state.play;
  if (!P.docs[songId]) {
    P.docs[songId] = DB.get('pdfs', songId).then(buf => {
      if (!buf) throw new Error('PDF não encontrado');
      return pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
    });
    P.docs[songId].catch(() => { delete P.docs[songId]; });
  }
  return P.docs[songId];
}
// ---------- cifras em texto + transposição ----------
const NOTES_S = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES_B = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_IDX = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11, 'B#': 0 };
const CHORD_RE = /^([A-G][#b]?)((?:m|maj|min|dim|aug|sus|add|M|º|°|\+|-)?[0-9]*(?:\([^)]*\))?(?:[a-zM0-9#b+º°-]*)?)(?:\/([A-G][#b]?))?$/;
function isChord(tok) { return CHORD_RE.test(tok); }
function transNote(n, st) {
  const i = NOTE_IDX[n]; if (i === undefined) return n;
  const j = ((i + st) % 12 + 12) % 12;
  return (n.includes('b') ? NOTES_B : NOTES_S)[j];
}
function transChord(tok, st) {
  if (!st) return tok;
  const m = tok.match(CHORD_RE); if (!m) return tok;
  return transNote(m[1], st) + m[2] + (m[3] ? '/' + transNote(m[3], st) : '');
}
function isChordLine(line) {
  const toks = line.trim().split(/\s+/).filter(t => t && !/^[|\-–—.:()x0-9]+$/i.test(t) && !/^\(?\d+x\)?$/i.test(t));
  return toks.length > 0 && toks.filter(isChord).length / toks.length >= 0.75;
}
function renderChordLine(line, st) {
  // mantém cada acorde na mesma coluna em que estava (se o nome crescer, empurra só o necessário)
  let html = '', col = 0;
  line.replace(/\S+/g, (tok, pos) => {
    const pad = Math.max(pos - col, col ? 1 : 0);
    html += ' '.repeat(pad); col += pad;
    if (isChord(tok)) { const t = transChord(tok, st); html += `<b class="ch">${esc(t)}</b>`; col += t.length; }
    else { html += esc(tok); col += tok.length; }
    return tok;
  });
  return html;
}
function renderTxt(text, st) {
  return text.replace(/\r\n?/g, '\n').split('\n').map(line => {
    const tom = line.match(/^(\s*tom\s*:\s*)([A-G][#b]?)(m?)(.*)$/i);   // linha "Tom: G"
    if (tom) return esc(tom[1]) + `<b class="ch">${esc(transNote(tom[2].toUpperCase()[0] + tom[2].slice(1), st) + tom[3])}</b>` + esc(tom[4]);
    if (isChordLine(line)) return renderChordLine(line, st);
    // acordes entre colchetes no meio da letra: [C]Letra
    return esc(line).replace(/\[([A-G][^\]\s]{0,10})\]/g, (m0, c) => isChord(c) ? `<b class="ch">[${esc(transChord(c, st))}]</b>` : m0);
  }).join('\n');
}
function keyName(st) { return st === 0 ? 'Tom original' : (st > 0 ? '+' : '') + st; }
async function setTranspose(delta) {
  const P = state.play; if (!P) return;
  const s = song(P.seq[P.i].songId); if (!s || s.type !== 'txt') return;
  let t = (s.transpose || 0) + delta; if (t > 11) t -= 12; if (t < -11) t += 12;
  s.transpose = delta === 0 ? 0 : t; await DB.put('songs', s); loadCurrent(false, true);
}

async function loadCurrent(scrollToEnd = false, keepScroll = false) {
  const P = state.play; const item = P.seq[P.i]; const tok = ++P.token;
  const s = song(item.songId);
  $('#plMomento').textContent = isPop() ? (s && s.artist || '') : (item.moment || '');
  $('#plNome').textContent = s ? s.title : '';
  $('#plPos').textContent = P.seq.length > 1 ? `${P.i + 1}/${P.seq.length}` : '';
  const prev = P.seq[P.i - 1], next = P.seq[P.i + 1];
  $('#plAnt').disabled = !prev; $('#plProx').disabled = !next;
  $('#plAntNome').textContent = prev ? song(prev.songId).title : '';
  $('#plProxNome').textContent = next ? (!isPop() && next.moment && next.moment !== item.moment ? next.moment + ': ' : '') + song(next.songId).title : (P.seq.length > 1 ? 'Fim' : '');
  $('#plDrawer').querySelectorAll('button').forEach(b => b.classList.toggle('cur', +b.dataset.i === P.i));

  const pages = $('#plPages');
  const isTxt = s && s.type === 'txt';
  $('#plTom').style.display = isTxt ? '' : 'none';
  if (isTxt) {
    const st = s.transpose || 0;
    $('#plTomVal').textContent = keyName(st);
    const keep = $('#plScroll').scrollTop;
    const text = await DB.get('pdfs', item.songId);
    if (tok !== P.token) return;
    pages.style.width = '100%';
    pages.innerHTML = `<pre class="cifra" style="font-size:${Math.round(18 * state.zoom)}px">${renderTxt(text || '', st)}</pre>`;
    $('#plScroll').scrollTop = keepScroll ? keep : (scrollToEnd ? $('#plScroll').scrollHeight : 0);
    return;
  }
  pages.style.width = (state.zoom * 100) + '%';
  pages.innerHTML = '<div class="pl-msg">Carregando…</div>';
  try {
    const doc = await getDoc(item.songId);
    if (tok !== P.token) return;
    const cssW = $('#plScroll').clientWidth * state.zoom;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const frag = document.createDocumentFragment();
    const canvases = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (tok !== P.token) return;
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (cssW * dpr) / vp1.width });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.aspectRatio = `${vp.width} / ${vp.height}`;
      frag.appendChild(c); canvases.push([page, c, vp]);
    }
    pages.innerHTML = ''; pages.appendChild(frag);
    $('#plScroll').scrollTop = scrollToEnd ? $('#plScroll').scrollHeight : 0;
    $('#plScroll').scrollLeft = 0;
    for (const [page, c, vp] of canvases) {
      if (tok !== P.token) return;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    }
    if (next && song(next.songId).type !== 'txt') getDoc(next.songId).catch(() => {});   // pré-carrega o próximo
  } catch (err) {
    if (tok === P.token) pages.innerHTML = `<div class="pl-msg">Não foi possível abrir este PDF.<br>${esc(err.message || err)}</div>`;
  }
}
function go(delta, scrollToEnd = false) {
  const P = state.play; const j = P.i + delta;
  if (j < 0 || j >= P.seq.length) return;
  P.i = j; loadCurrent(scrollToEnd);
}
function renderDrawer() {
  const P = state.play; let last = null;
  $('#plDrawer').innerHTML = P.seq.map((it, i) => {
    const h = it.moment && it.moment !== last ? `<div class="dh">${esc(it.moment)}</div>` : '';
    last = it.moment;
    return h + `<button data-i="${i}">${esc(song(it.songId).title)}</button>`;
  }).join('');
  $('#plDrawer').querySelectorAll('button').forEach(b => b.onclick = () => {
    P.i = +b.dataset.i; $('#plDrawer').classList.remove('open'); loadCurrent(); });
}
$('#plSair').onclick = stopPlayer;
$('#plAnt').onclick = () => go(-1);
$('#plProx').onclick = () => go(1);
$('#plLista').onclick = () => $('#plDrawer').classList.toggle('open');
$('#plTomMenos').onclick = () => setTranspose(-1);
$('#plTomMais').onclick = () => setTranspose(1);
$('#plTomVal').onclick = () => setTranspose(0);
$('#plMais').onclick = () => setZoom(state.zoom + 0.25);
$('#plMenos').onclick = () => setZoom(state.zoom - 0.25);
$('#plNoite').onclick = () => { state.night = !state.night; $('#player').classList.toggle('noite', state.night); DB.put('meta', state.night, 'night'); };
function setZoom(z) {
  z = Math.max(0.5, Math.min(2.5, Math.round(z * 100) / 100));
  if (z === state.zoom) return;
  state.zoom = z; DB.put('meta', z, 'zoom'); toast(`Tamanho: ${Math.round(z * 100)}%`); loadCurrent();
}

// rolar página / trocar cântico (pedal Bluetooth, teclado, toques)
function pageStep(dir) {
  const sc = $('#plScroll'); const h = sc.clientHeight * 0.85;
  const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
  const atTop = sc.scrollTop <= 2;
  if (dir > 0) { atEnd ? go(1) : sc.scrollBy({ top: h, behavior: 'smooth' }); }
  else { atTop ? go(-1, true) : sc.scrollBy({ top: -h, behavior: 'smooth' }); }
}
document.addEventListener('keydown', (e) => {
  if (!state.play) return;
  const fwd = ['PageDown', 'ArrowDown', 'ArrowRight', ' ', 'Enter'];
  const back = ['PageUp', 'ArrowUp', 'ArrowLeft'];
  if (fwd.includes(e.key)) { e.preventDefault(); pageStep(1); }
  else if (back.includes(e.key)) { e.preventDefault(); pageStep(-1); }
  else if (e.key === 'Escape') stopPlayer();
});
// deslizar para o lado = trocar de cântico
(() => {
  let x0, y0, t0;
  const sc = $('#plScroll');
  sc.addEventListener('touchstart', e => { if (e.touches.length !== 1) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
  sc.addEventListener('touchend', e => {
    if (x0 == null || !state.play) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (state.zoom <= 1 && Math.abs(dx) > 90 && Math.abs(dy) < 60 && Date.now() - t0 < 600) go(dx < 0 ? 1 : -1);
    x0 = null;
  }, { passive: true });
})();
let resizeT; window.addEventListener('resize', () => { if (state.play) { clearTimeout(resizeT); resizeT = setTimeout(() => loadCurrent(), 250); } });

// botão "voltar" do Android
window.appBack = function () {
  if ($('#modal').classList.contains('show')) { closeModal(); return true; }
  if ($('#plDrawer').classList.contains('open')) { $('#plDrawer').classList.remove('open'); return true; }
  if (state.play) { stopPlayer(); return true; }
  if ($('#editor').classList.contains('active')) { $('#edVoltar').click(); return true; }
  if ($('#main').classList.contains('active')) { show('home'); return true; }
  return false;
};
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

load().catch(err => { document.body.innerHTML = `<div class="empty">Erro ao abrir o banco de dados: ${esc(err.message || err)}</div>`; });
