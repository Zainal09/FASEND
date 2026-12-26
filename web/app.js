'use strict';
var API = 'https://znvpmfridqgygppncxxb.supabase.co';
var APIKEY = 'sb_publishable_WPOSKWkbLsi8-Gsrkb1BNQ_t9B3e4as';
var KEY = 'zeesend-online', MAX = 50 * 1024 * 1024;
var S = JSON.parse(localStorage.getItem(KEY) || 'null');
var CREDIT = 'By Zennskyy | Claude', VERSION = 'v0.3';
var older = {cursor: {}, done: {}, busy: false}, hasMore = false;
var view = {name: 'chats'}, rec = null, cam = null, urls = [], renderNo = 0;
var app = document.getElementById('app');
var data = {friends: [], messages: []}, lastSync = '', syncing = null, refreshing = null, offline = false, updateChat = null;

function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

// ---- Supabase ----
function call(method, path, body, headers) {
  var h = Object.assign({apikey: APIKEY}, headers || {});
  if (S) h.Authorization = 'Bearer ' + S.access;
  if (body && !(body instanceof Blob)) { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  return fetch(API + path, {method: method, headers: h, body: body || undefined});
}
function fail(res) {
  return res.json().catch(function () { return {}; }).then(function (j) {
    throw new Error(j.msg || j.error_description || j.message || ('Gagal (' + res.status + ')'));
  });
}
function refresh() {
  if (!refreshing) refreshing = fetch(API + '/auth/v1/token?grant_type=refresh_token', {
    method: 'POST', headers: {apikey: APIKEY, 'Content-Type': 'application/json'},
    body: JSON.stringify({refresh_token: S.refresh})
  }).then(function (r) {
    if (!r.ok) { if (r.status < 500 && r.status !== 429) logout(); return fail(r); }
    return r.json().then(function (j) { S.access = j.access_token; S.refresh = j.refresh_token; save(); });
  }).finally(function () { refreshing = null; });
  return refreshing;
}
function api(method, path, body, headers) {
  return call(method, path, body, headers).then(function (r) {
    if (r.status === 401 || r.status === 403 && path.indexOf('/storage/') === 0) {
      return refresh().then(function () { return call(method, path, body, headers); });
    }
    return r;
  }).then(function (r) {
    if (!r.ok) return fail(r);
    if (path.indexOf('/storage/v1/object/authenticated/') === 0) return r.blob();
    return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
  });
}
function errorText(e) {
  var t = e.message || '';
  if (/Failed to fetch/i.test(t)) return 'Tidak ada sambungan internet.';
  if (/row-level security.*friendships/i.test(t)) return 'Permintaan tidak bisa dikirim.';
  if (/token has expired|otp/i.test(t)) return 'Kode salah atau sudah kedaluwarsa.';
  if (/rate limit|security purposes/i.test(t)) return 'Terlalu sering. Coba lagi nanti.';
  if (/different from the old/i.test(t)) return 'Kata sandi baru harus berbeda dari yang lama.';
  if (/Invalid login/i.test(t)) return 'Email atau kata sandi salah.';
  if (/already registered/i.test(t)) return 'Email sudah terdaftar. Silakan masuk.';
  if (/at least 6|weak/i.test(t)) return 'Kata sandi minimal 6 karakter.';
  return t;
}
function oops(e) { toast(errorText(e)); }

function signIn(email, password, name) {
  var path = name ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password';
  var body = {email: email, password: password};
  if (name) body.data = {name: name};
  return api('POST', path, body).then(function (j) {
    if (!j.access_token) throw new Error('Matikan "Confirm email" di Supabase, lalu coba lagi.');
    S = {access: j.access_token, refresh: j.refresh_token, later: [], hidden: [], topics: {},
      me: {id: j.user.id, name: (j.user.user_metadata || {}).name || name || email.split('@')[0], status: 'Santai'}};
    save();
    return api('GET', '/rest/v1/profiles?select=*&id=eq.' + S.me.id).then(function (rows) {
      if (rows.length) { S.me.name = rows[0].name; S.me.status = rows[0].status; save(); return; }
      S.me.name = S.me.name.slice(0, 40);
      return api('POST', '/rest/v1/profiles', {id: S.me.id, name: S.me.name});
    }).catch(function (e) { S = null; localStorage.removeItem(KEY); throw e; });
  });
}
function logout() {
  localStorage.removeItem(KEY); S = null;
  data = {friends: [], messages: []}; lastSync = '';
  older = {cursor: {}, done: {}, busy: false}; hasMore = false;
  indexedDB.deleteDatabase(KEY);
  view = {name: 'chats'}; closeSheet(); stopCam(); stopRec(false); render();
}

// ---- sinkronisasi ----
function toMsg(r) {
  var chat = r.sender === S.me.id ? r.recipient : r.sender;
  return {id: r.id, chat: chat, mine: r.sender === S.me.id, topic: r.topic, type: r.type, text: r.body,
    blob: r.file_path, fileName: r.file_name, size: r.file_size, at: Date.parse(r.created_at), raw: r.created_at};
}
function signature() {
  return JSON.stringify([data.friends, data.messages.map(function (m) { return m.id; })]);
}
function sync(full) {
  if (!S) return Promise.resolve();
  if (syncing) return full ? syncing.then(function () { return sync(true); }) : syncing;
  var me = S.me.id, before = signature();
  var since = !full && lastSync ? '&created_at=gte.' + encodeURIComponent(new Date(Date.parse(lastSync) - 15000).toISOString()) : '';
  syncing = Promise.all([
    api('GET', '/rest/v1/friendships?select=*'),
    api('GET', '/rest/v1/profiles?select=*'),
    api('GET', '/rest/v1/messages?select=*&order=created_at.desc&limit=500' + since)
  ]).then(function (res) {
    if (!S || S.me.id !== me) return;
    var people = {};
    res[1].forEach(function (p) { people[p.id] = p; });
    data.friends = res[0].map(function (f) {
      var other = f.requester === me ? f.addressee : f.requester, p = people[other] || {};
      return {id: other, name: p.name || 'Pengguna', status: p.status || '', accepted: f.accepted, incoming: f.addressee === me};
    }).sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    var got = res[2].map(toMsg), seen = {};
    var all = got.concat(data.messages);
    if (full) {
      hasMore = res[2].length === 500;
      var edge = hasMore ? got[got.length - 1].at : -Infinity;
      all = got.concat(data.messages.filter(function (m) { return m.at < edge; }));
    }
    data.messages = all.filter(function (m) {
      if (seen[m.id] || S.hidden.indexOf(m.id) >= 0) return false;
      return (seen[m.id] = true);
    }).sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
    if (data.messages.length) lastSync = data.messages[data.messages.length - 1].raw;
    var was = offline; offline = false;
    if (before !== signature() || was) refreshView();
  }).catch(function (e) {
    if (S && !offline) { offline = true; refreshView(); }
    console.warn(e.message);
  }).finally(function () { syncing = null; });
  return syncing;
}
function refreshView() {
  if (!S || view.name === 'scan') return;
  if (view.name === 'chat') { if (updateChat) updateChat(); return; }
  render();
}
setInterval(function () { if (!document.hidden) sync(); }, 4000);
document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(true); });
function el(tag, attrs, kids) {
  var e = document.createElement(tag);
  for (var k in attrs || {}) {
    if (k.slice(0, 2) === 'on') e[k] = attrs[k];
    else if (k === 'class') e.className = attrs[k];
    else e.setAttribute(k, attrs[k]);
  }
  [].concat(kids === undefined ? [] : kids).forEach(function (c) {
    if (c !== null) e.appendChild(typeof c === 'object' ? c : document.createTextNode(c));
  });
  return e;
}
function btn(text, fn, cls) { return el('button', {type: 'button', onclick: fn, class: cls || ''}, text); }
function initials(n) { return n.trim().split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }
function time(t) { return new Date(t).toLocaleTimeString('id-ID', {hour: '2-digit', minute: '2-digit'}); }
function contact(id) { return data.friends.filter(function (c) { return c.id === id; })[0]; }
function msgs(id) { return data.messages.filter(function (m) { return m.chat === id; }); }
function topicsOf(id) {
  var list = ['Umum'].concat(S.topics[id] || [], msgs(id).map(function (m) { return m.topic; }));
  return list.filter(function (t, i) { return list.indexOf(t) === i; });
}
function openChat(id) { go('chat', {id: id, topic: (msgs(id).slice(-1)[0] || {}).topic || 'Umum'}); sync(true); }

// ---- pesan lama, 100 per halaman ----
function canLoadOlder(id) { return hasMore && !older.done[id]; }
function loadOlder(id) {
  if (older.busy || !canLoadOlder(id)) return Promise.resolve();
  var state = older, first = msgs(id)[0];
  var before = state.cursor[id] || (first ? first.raw : new Date().toISOString());
  state.busy = true;
  return api('GET', '/rest/v1/messages?select=*&or=(sender.eq.' + id + ',recipient.eq.' + id + ')&created_at=lt.' +
    encodeURIComponent(before) + '&order=created_at.desc&limit=100').then(function (rows) {
    if (state !== older) return;
    if (rows.length < 100) state.done[id] = true;
    if (rows.length) state.cursor[id] = rows[rows.length - 1].created_at;
    var seen = {};
    data.messages.forEach(function (m) { seen[m.id] = true; });
    rows.map(toMsg).forEach(function (m) { if (!seen[m.id] && S.hidden.indexOf(m.id) < 0) data.messages.push(m); });
    data.messages.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
  }).finally(function () { state.busy = false; });
}

// ---- penyimpanan file (IndexedDB) ----
function db(mode, fn) {
  return new Promise(function (ok, fail) {
    var open = indexedDB.open(KEY, 1);
    open.onupgradeneeded = function () { open.result.createObjectStore('files'); };
    open.onerror = function () { fail(open.error); };
    open.onsuccess = function () {
      var tx = open.result.transaction('files', mode), req = fn(tx.objectStore('files'));
      tx.oncomplete = function () { open.result.close(); ok(req.result); };
      tx.onerror = tx.onabort = function () { open.result.close(); fail(tx.error); };
    };
  });
}

// ---- navigasi ----
function go(name, extra) {
  stopCam(); stopRec(false); closeSheet();
  view = Object.assign({name: name}, extra || {});
  render();
}
window.goBack = function () {
  if (document.querySelector('.sheet')) { stopRec(false); closeSheet(); return true; }
  if (!S && resetting) { resetting = false; welcome(true); return true; }
  if (view.name !== 'chats' && S) { go(['rak', 'nanti', 'blokir'].indexOf(view.name) >= 0 ? 'profil' : 'chats'); return true; }
  return false;
};
function header(title, left, right) { return el('header', {}, [left || null, el('h1', {}, title), right || null]); }
function nav() {
  return el('nav', {}, [['chats', 'Chat'], ['profil', 'Profil']]
    .map(function (t) { return btn(t[1], function () { go(t[0]); }, view.name === t[0] ? 'sel' : ''); }));
}
function sheet(kids) {
  closeSheet();
  document.body.appendChild(el('div', {class: 'sheet'}, el('div', {}, kids)));
}
function closeSheet() { var s = document.querySelector('.sheet'); if (s) s.remove(); }
function toast(text) { sheet([el('div', {}, text), btn('Oke', closeSheet, 'primary')]); }

function render() {
  renderNo++;
  urls.forEach(URL.revokeObjectURL); urls = [];
  updateChat = null;
  app.textContent = '';
  if (!S) return welcome();
  screens[view.name]();
}

var resetting = false;
// Kode dikirim Supabase ke email; pesan di layar sama untuk email terdaftar maupun tidak
function forgot(address) {
  resetting = true;
  app.textContent = '';
  var email = el('input', {type: 'email', placeholder: 'Email', autocapitalize: 'off', 'aria-label': 'Email'});
  var code = el('input', {type: 'text', inputmode: 'numeric', placeholder: 'Kode dari email', maxlength: '10', 'aria-label': 'Kode'});
  var pass = el('input', {type: 'password', placeholder: 'Kata sandi baru (min. 6 karakter)', 'aria-label': 'Kata sandi baru'});
  var note = el('div', {class: 'muted', style: 'text-align:center'});
  var token = null;
  email.value = address;
  var post = function (method, path, body, headers) {
    return call(method, path, body, headers).then(function (r) { return r.ok ? r.json().catch(function () { return {}; }) : fail(r); });
  };
  var run = function (button, work) {
    button.disabled = true; note.textContent = 'Menghubungkan...';
    work().catch(function (e) { note.textContent = errorText(e); }).finally(function () { button.disabled = false; });
  };
  var send = btn('Kirim kode', function () {
    if (!email.value.trim()) { note.textContent = 'Isi email dulu.'; return; }
    token = null;
    run(send, function () {
      return post('POST', '/auth/v1/recover', {email: email.value.trim()}).then(function () {
        note.textContent = 'Jika email terdaftar, kode sudah dikirim. Cek juga folder spam.';
      });
    });
  });
  var change = btn('Ganti kata sandi', function () {
    if ((!token && !code.value.trim()) || pass.value.length < 6) { note.textContent = 'Isi kode dan kata sandi minimal 6 karakter.'; return; }
    run(change, function () {
      // kode hanya sekali pakai, jadi sesinya disimpan untuk percobaan ulang
      var session = token ? Promise.resolve() : post('POST', '/auth/v1/verify', {type: 'recovery', email: email.value.trim(), token: code.value.trim()})
        .then(function (j) { token = j.access_token; });
      return session.then(function () {
        return post('PUT', '/auth/v1/user', {password: pass.value}, {Authorization: 'Bearer ' + token});
      }).then(function () {
        resetting = false; welcome(true); toast('Kata sandi diganti. Silakan masuk.');
      });
    });
  }, 'primary');
  app.appendChild(el('main', {}, el('div', {class: 'center'}, [
    el('h1', {style: 'text-align:center;flex:none'}, 'Lupa kata sandi'),
    email, send, code, pass, note, change,
    btn('Kembali', function () { resetting = false; welcome(true); })
  ])));
}

function welcome(login) {
  app.textContent = '';
  var name = el('input', {type: 'text', placeholder: 'Nama panggilanmu', maxlength: '40', 'aria-label': 'Nama'});
  var email = el('input', {type: 'email', placeholder: 'Email', autocapitalize: 'off', 'aria-label': 'Email'});
  var pass = el('input', {type: 'password', placeholder: 'Kata sandi (min. 6 karakter)', 'aria-label': 'Kata sandi'});
  var error = el('div', {class: 'muted', style: 'text-align:center;color:#FF8FB1'});
  var submit = btn(login ? 'Masuk' : 'Mulai gratis', function () {
    var n = name.value.trim(), m = email.value.trim();
    if ((!login && !n) || !m || pass.value.length < 6) { error.textContent = 'Lengkapi semua isian. Kata sandi minimal 6 karakter.'; return; }
    submit.disabled = true; error.textContent = 'Menghubungkan...';
    signIn(m, pass.value, login ? '' : n).then(function () { view = {name: 'chats'}; render(); sync(true); })
      .catch(function (e) { submit.disabled = false; error.textContent = errorText(e); });
  }, 'primary');
  app.appendChild(el('main', {}, el('div', {class: 'center'}, [
    el('h1', {style: 'text-align:center;letter-spacing:8px;flex:none'}, 'FASEND'),
    el('div', {class: 'muted', style: 'text-align:center'}, CREDIT),
    el('div', {class: 'muted', style: 'text-align:center'}, 'Gratis. Tanpa nomor HP. Berteman lewat QR.'),
    login ? null : name, email, pass, error, submit,
    login ? btn('Lupa kata sandi?', function () { forgot(email.value.trim()); }) : null,
    btn(login ? 'Belum punya akun? Daftar' : 'Sudah punya akun? Masuk', function () { welcome(!login); })
  ])));
}

function preview(m) { return m.type === 'text' ? m.text : {image: 'Foto', video: 'Video', audio: 'Pesan suara', file: m.fileName}[m.type]; }
function chatItem(c) {
  var last = msgs(c.id).slice(-1)[0];
  return el('button', {type: 'button', class: 'item', onclick: function () { openChat(c.id); }}, [
    el('span', {class: 'av'}, initials(c.name)),
    el('span', {class: 'grow'}, [c.name, el('span', {class: 'muted'}, c.status ? ' · ' + c.status : ''), el('br'), el('span', {class: 'muted'}, last ? preview(last) : 'Belum ada pesan')]),
    el('span', {class: 'muted'}, last ? time(last.at) : '')
  ]);
}
function match(id) { return 'or=(and(requester.eq.' + id + ',addressee.eq.' + S.me.id + '),and(requester.eq.' + S.me.id + ',addressee.eq.' + id + '))'; }
function requestItem(c) {
  return el('div', {class: 'item'}, [
    el('span', {class: 'av'}, initials(c.name)),
    el('span', {class: 'grow'}, [c.name, el('br'), el('span', {class: 'muted'}, c.incoming ? 'Ingin berteman' : 'Menunggu persetujuan')]),
    c.incoming ? btn('Terima', function () {
      api('PATCH', '/rest/v1/friendships?' + match(c.id), {accepted: true}).then(function () { return sync(true); }).catch(oops);
    }, 'primary') : null,
    btn(c.incoming ? 'Tolak' : 'Batal', function () {
      api('DELETE', '/rest/v1/friendships?' + match(c.id)).then(function () { return sync(true); }).catch(oops);
    })
  ]);
}
function refreshFriends() { closeSheet(); go('chats'); return sync(true); }
function friendMenu(c) {
  sheet([
    btn('Hapus teman', function () {
      confirmSheet('Hapus ' + c.name + ' dari teman? Riwayat chat disembunyikan dan muncul lagi jika berteman kembali.', 'Hapus teman', function () {
        api('DELETE', '/rest/v1/friendships?' + match(c.id)).then(refreshFriends).catch(oops);
      });
    }),
    btn('Blokir', function () {
      confirmSheet('Blokir ' + c.name + '? Dia tidak bisa mengirim pesan atau permintaan teman.', 'Blokir', function () {
        api('POST', '/rest/v1/blocks', {blocked: c.id, name: c.name.slice(0, 40)}).then(refreshFriends).catch(oops);
      });
    }),
    btn('Tutup', closeSheet)
  ]);
}
function confirmSheet(text, yes, fn) { sheet([el('div', {}, text), btn(yes, fn, 'primary'), btn('Batal', closeSheet)]); }
function unblock(id) { return api('DELETE', '/rest/v1/blocks?blocked=eq.' + id); }
function status() { return offline ? el('div', {class: 'muted', style: 'text-align:center;color:#FF8FB1'}, 'Tidak tersambung. Mencoba lagi...') : null; }

var screens = {
  chats: function () {
    var latest = function (c) { var m = msgs(c.id).slice(-1)[0]; return m ? m.at : 0; };
    var friends = data.friends.filter(function (c) { return c.accepted; }).sort(function (a, b) { return latest(b) - latest(a); });
    var waiting = data.friends.filter(function (c) { return !c.accepted; });
    app.appendChild(header('Chat', null, btn('+ Pindai QR', function () { go('scan'); }, 'primary')));
    var main = el('main', {}, [status()].concat(waiting.map(requestItem), friends.map(chatItem)));
    if (!friends.length && !waiting.length) main.appendChild(el('div', {class: 'muted'}, 'Belum ada teman. Pindai QR temanmu, atau tunjukkan QR kamu di Profil.'));
    app.appendChild(main);
    app.appendChild(nav());
  },

  chat: function () {
    var c = contact(view.id);
    if (!c || !c.accepted) { view = {name: 'chats'}; return render(); }
    var mine = renderNo, nodes = {};
    var title = el('span'), sub = el('div', {class: 'muted'});
    app.appendChild(header([title, sub], btn('←', function () { go('chats'); }), btn('⋮', function () { friendMenu(c); })));
    var topics = el('div', {class: 'row', style: 'overflow-x:auto;padding:0 16px 8px;flex-shrink:0'});
    var list = el('main');
    var more = btn('Muat pesan lama', function () { fetchOlder(); });
    var fetchOlder = function () {
      if (older.busy || !canLoadOlder(c.id)) return;
      more.textContent = 'Memuat...';
      var height = list.scrollHeight, top = list.scrollTop;
      loadOlder(c.id).then(function () {
        if (mine !== renderNo) return;
        updateChat();
        list.scrollTop = top + list.scrollHeight - height;
      }).catch(oops).finally(function () { more.textContent = 'Muat pesan lama'; });
    };
    list.appendChild(more);
    list.onscroll = function () { if (list.scrollTop < 40) fetchOlder(); };
    app.appendChild(topics); app.appendChild(list);
    updateChat = function () {
      var now = contact(view.id);
      if (!now || !now.accepted) return go('chats');
      title.textContent = now.name; sub.textContent = now.status;
      more.hidden = !canLoadOlder(c.id);
      topics.textContent = '';
      topicsOf(c.id).forEach(function (t) {
        topics.appendChild(btn(t, function () { go('chat', {id: c.id, topic: t}); }, t === view.topic ? 'on' : ''));
      });
      topics.appendChild(btn('+ Topik', function () { newTopic(c); }));
      var bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
      var shown = msgs(c.id).filter(function (m) { return m.topic === view.topic; }), keep = {};
      var next = more.nextSibling;
      shown.forEach(function (m, i) {
        keep[m.id] = true;
        if (!nodes[m.id]) {
          nodes[m.id] = bubble(m, mine); list.insertBefore(nodes[m.id], next);
          if (m.mine && i === shown.length - 1) bottom = true;
        } else next = nodes[m.id].nextSibling;
      });
      Object.keys(nodes).forEach(function (id) { if (!keep[id]) { nodes[id].remove(); delete nodes[id]; } });
      if (bottom) list.scrollTop = list.scrollHeight;
    };
    var input = el('input', {type: 'text', placeholder: 'Tulis pesan...', maxlength: '4000', 'aria-label': 'Tulis pesan'});
    var send = function () {
      var t = input.value.trim();
      if (!t) return;
      input.value = '';
      post({recipient: c.id, topic: view.topic, type: 'text', body: t}).catch(function (e) { input.value = t; oops(e); });
    };
    input.onkeydown = function (e) { if (e.key === 'Enter') send(); };
    var file = el('input', {type: 'file', onchange: function () { sendFile(file.files[0]); }});
    var pick = function (accept) { closeSheet(); file.accept = accept; file.value = ''; file.click(); };
    app.appendChild(el('div', {id: 'composer'}, [
      file,
      btn('+', function () {
        sheet([btn('Foto', function () { pick('image/*'); }), btn('Video', function () { pick('video/*'); }),
          btn('File', function () { pick('*/*'); }), btn('Tutup', closeSheet)]);
      }),
      input,
      btn('VN', startRec),
      btn('➤', send, 'primary')
    ]));
    updateChat();
    list.scrollTop = list.scrollHeight;
  },

  rak: function () {
    var mine = renderNo, f = view.filter || 'all';
    app.appendChild(header('Rak', btn('←', function () { go('profil'); })));
    var main = el('main', {}, el('div', {class: 'row', style: 'overflow-x:auto'},
      [['all', 'Semua'], ['image', 'Foto'], ['video', 'Video'], ['file', 'File'], ['audio', 'VN']].map(function (x) {
        return btn(x[1], function () { go('rak', {filter: x[0]}); }, f === x[0] ? 'on' : '');
      })));
    var found = data.messages.filter(function (m) { return contact(m.chat) && m.type !== 'text' && (f === 'all' || m.type === f); }).reverse();
    found.forEach(function (m) {
      main.appendChild(el('div', {class: 'muted'}, contact(m.chat).name + ' · ' + m.topic));
      main.appendChild(bubble(m, mine));
    });
    if (!found.length) main.appendChild(el('div', {class: 'muted'}, 'Belum ada file di sini.'));
    app.appendChild(main);
  },

  nanti: function () {
    app.appendChild(header('Nanti', btn('←', function () { go('profil'); })));
    var saved = data.messages.filter(function (m) { return S.later.indexOf(m.id) >= 0 && contact(m.chat); });
    app.appendChild(el('main', {}, saved.length ? saved.map(function (m) {
      return el('div', {class: 'item'}, [
        el('span', {class: 'grow'}, [contact(m.chat).name, el('br'), el('span', {class: 'muted'}, preview(m))]),
        btn('Buka', function () { go('chat', {id: m.chat, topic: m.topic}); }, 'primary'),
        btn('Selesai', function () { toggleLater(m); render(); })
      ]);
    }) : el('div', {class: 'muted'}, 'Tekan lama sebuah pesan, lalu pilih "Simpan untuk nanti".')));
  },

  profil: function () {
    app.appendChild(header('Profil'));
    var qr = qrcode(0, 'M');
    qr.addData('fasend:2:' + S.me.id + ':' + encodeURIComponent(S.me.name));
    qr.make();
    app.appendChild(el('main', {}, [
      el('div', {style: 'text-align:center;font-weight:800;font-size:20px'}, S.me.name),
      el('div', {class: 'qr'}, el('img', {src: qr.createDataURL(6, 8), alt: 'QR saya'})),
      el('div', {class: 'muted', style: 'text-align:center'}, 'Teman memindai kode ini untuk menambahkanmu.'),
      el('div', {class: 'row'}, ['Santai', 'Fokus', 'Tidur'].map(function (s) {
        var b = btn(s, function () {
          api('PATCH', '/rest/v1/profiles?id=eq.' + S.me.id, {status: s}).then(function () { S.me.status = s; save(); render(); }).catch(oops);
        }, S.me.status === s ? 'on' : '');
        b.style.flex = '1';
        return b;
      })),
      btn('Rak (foto, video, file)', function () { go('rak'); }),
      btn('Nanti (pesan disimpan)', function () { go('nanti'); }),
      btn('Daftar blokir', function () { go('blokir'); }),
      btn('Keluar', function () { sheet([el('div', {}, 'Keluar dari akun ini?'), btn('Keluar', logout, 'primary'), btn('Batal', closeSheet)]); }),
      el('div', {class: 'muted', style: 'text-align:center'}, 'FASEND ' + VERSION + ' · ' + CREDIT)
    ]));
    app.appendChild(nav());
  },

  blokir: function () {
    var mine = renderNo;
    app.appendChild(header('Diblokir', btn('←', function () { go('profil'); })));
    var main = el('main', {}, el('div', {class: 'muted'}, 'Memuat...'));
    app.appendChild(main);
    api('GET', '/rest/v1/blocks?select=*&order=created_at.desc').then(function (rows) {
      if (mine !== renderNo) return;
      main.textContent = '';
      rows.forEach(function (b) {
        main.appendChild(el('div', {class: 'item'}, [el('span', {class: 'grow'}, b.name),
          btn('Buka blokir', function () { unblock(b.blocked).then(function () { go('blokir'); }).catch(oops); })]));
      });
      if (!rows.length) main.appendChild(el('div', {class: 'muted'}, 'Tidak ada yang diblokir.'));
    }).catch(function (e) { if (mine === renderNo) main.textContent = errorText(e); });
  },

  scan: function () {
    var mine = renderNo;
    app.appendChild(header('Pindai QR', null, btn('Tutup', function () { go('chats'); })));
    var video = el('video', {id: 'cam', playsinline: '', muted: ''});
    var file = el('input', {type: 'file', accept: 'image/*', onchange: function () { readImage(file.files[0]); }});
    app.appendChild(el('main', {}, [video, file,
      btn('Pindai dari gambar di galeri', function () { file.value = ''; file.click(); }),
      btn('Tampilkan QR saya', function () { go('profil'); }, 'primary')]));
    navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}}).then(function (stream) {
      if (mine !== renderNo) return stream.getTracks().forEach(function (t) { t.stop(); });
      cam = stream; video.srcObject = stream; video.play();
      var tick = function () {
        if (mine !== renderNo) return;
        var found = video.videoWidth ? decode(video, video.videoWidth, video.videoHeight) : null;
        if (found && /^(fa|zee)send:2:/.test(found)) addFriend(found);
        else setTimeout(tick, 250);
      };
      tick();
    }).catch(function () { if (mine === renderNo) video.replaceWith(el('div', {class: 'muted'}, 'Kamera tidak bisa dibuka. Gunakan gambar dari galeri.')); });
  }
};

// ---- pesan ----
function post(row) {
  return api('POST', '/rest/v1/messages', row, {Prefer: 'return=representation'}).then(function (rows) {
    var m = toMsg(rows[0]);
    if (!data.messages.some(function (x) { return x.id === m.id; })) data.messages.push(m);
    refreshView();
  });
}
function sendFile(f) {
  if (!f) return;
  if (f.size > MAX) return toast('Ukuran maksimal 50 MB.');
  var type = f.type.indexOf('image/') === 0 ? 'image' : f.type.indexOf('video/') === 0 ? 'video' : 'file';
  store(f, {type: type, fileName: f.name, size: f.size});
}
function store(blob, info) {
  var to = view.id, topic = view.topic;
  var ext = (/\.[A-Za-z0-9]{1,8}$/.exec(info.fileName) || [''])[0];
  var path = S.me.id + '/' + to + '/' + uid() + ext;
  toast('Mengirim...');
  var sending = document.querySelector('.sheet');
  api('POST', '/storage/v1/object/media/' + path, blob, {'Content-Type': blob.type || 'application/octet-stream'}).then(function () {
    db('readwrite', function (s) { return s.put(blob, path); }).catch(function () {});
    return post({recipient: to, topic: topic, type: info.type, file_path: path, file_name: info.fileName.slice(-200), file_size: blob.size});
  }).then(function () { sending.remove(); }).catch(oops);
}
function fetchFile(path) {
  return db('readonly', function (s) { return s.get(path); }).then(function (cached) {
    if (cached) return cached;
    return api('GET', '/storage/v1/object/authenticated/media/' + path.split('/').map(encodeURIComponent).join('/')).then(function (blob) {
      db('readwrite', function (s) { return s.put(blob, path); }).catch(function () {});
      return blob;
    });
  });
}
function toggleLater(m) {
  var i = S.later.indexOf(m.id);
  if (i < 0) S.later.push(m.id); else S.later.splice(i, 1);
  save();
}
function bubble(m, mine) {
  var body = el('div');
  if (m.type === 'text') body.textContent = m.text;
  else if (m.type === 'file') body.textContent = '📄 ' + m.fileName + ' (' + Math.ceil(m.size / 1024) + ' KB)';
  else {
    body.textContent = 'Memuat...';
    var load = function () {
      body.textContent = 'Memuat...';
      fetchFile(m.blob).then(function (blob) {
        if (mine !== renderNo) return;
        var url = URL.createObjectURL(blob); urls.push(url);
        var media = el({image: 'img', video: 'video', audio: 'audio'}[m.type], {src: url});
        if (m.type === 'image') media.alt = m.fileName || 'Foto'; else media.controls = true;
        body.textContent = ''; body.appendChild(media);
        if (m.type === 'audio') {
          var speed = btn('1x', function () {
            var next = media.playbackRate === 1 ? 1.5 : media.playbackRate === 1.5 ? 2 : 1;
            media.playbackRate = next; speed.textContent = next + 'x';
          });
          body.appendChild(speed);
        }
      }).catch(function () { body.textContent = ''; body.appendChild(btn('Gagal memuat. Coba lagi', load)); });
    };
    // video diunduh hanya saat diminta agar hemat kuota
    if (m.type === 'video') { body.textContent = ''; body.appendChild(btn('▶ Putar video', load)); }
    else load();
  }
  var saved = function () { return S.later.indexOf(m.id) >= 0; };
  var star = el('span', {}, saved() ? '★' : '');
  var remove = function () {
    sheet([el('div', {}, m.mine ? 'Hapus pesan ini untuk berdua?' : 'Sembunyikan pesan ini di HP kamu?'), btn('Hapus', function () {
      closeSheet();
      var drop = function () {
        data.messages = data.messages.filter(function (x) { return x.id !== m.id; }); refreshView();
      };
      if (!m.mine) { S.hidden.push(m.id); save(); return drop(); }
      api('DELETE', '/rest/v1/messages?id=eq.' + m.id).then(function () {
        drop();
        if (m.blob) return api('DELETE', '/storage/v1/object/media/' + m.blob);
      }).catch(oops);
    }, 'primary'), btn('Batal', closeSheet)]);
  };
  var menu = function (e) {
    e.preventDefault();
    sheet([
      btn(saved() ? 'Batal simpan' : 'Simpan untuk nanti', function () {
        toggleLater(m); closeSheet();
        if (view.name === 'chat') star.textContent = saved() ? '★' : ''; else render();
      }),
      m.type === 'text' ? btn('Salin teks', function () { closeSheet(); copy(m.text); }) : null,
      btn('Hapus', remove),
      btn('Tutup', closeSheet)
    ].filter(Boolean));
  };
  var box = el('div', {class: m.mine ? 'msg' : 'msg in', oncontextmenu: menu}, [body, el('div', {class: 'meta'}, [star, time(m.at)])]);
  if (/iP(hone|ad|od)/.test(navigator.userAgent)) { // Safari iOS tidak memicu contextmenu
    var hold, stop = function () { clearTimeout(hold); };
    box.addEventListener('touchstart', function (e) { hold = setTimeout(function () { menu(e); }, 500); }, {passive: true});
    ['touchend', 'touchmove', 'touchcancel'].forEach(function (n) { box.addEventListener(n, stop); });
  }
  return box;
}
function copy(text) {
  var t = el('textarea'); t.value = text;
  document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
}
function newTopic(c) {
  var name = el('input', {type: 'text', placeholder: 'Nama topik', maxlength: '30', 'aria-label': 'Nama topik'});
  sheet([name, btn('Buat topik', function () {
    var n = name.value.trim();
    if (!n) return;
    if (topicsOf(c.id).indexOf(n) < 0) { S.topics[c.id] = (S.topics[c.id] || []).concat(n); save(); }
    go('chat', {id: c.id, topic: n});
  }, 'primary'), btn('Batal', closeSheet)]);
}

// ---- pesan suara ----
function startRec() {
  if (rec) return;
  var mine = renderNo;
  navigator.mediaDevices.getUserMedia({audio: true}).then(function (stream) {
    var stopTracks = function () { stream.getTracks().forEach(function (t) { t.stop(); }); };
    if (mine !== renderNo || rec) return stopTracks();
    var parts = [], r = new MediaRecorder(stream), started = Date.now();
    var label = el('div', {style: 'text-align:center;font-size:36px;font-weight:800'}, '0:00');
    rec = {r: r, keep: false};
    var timer = setInterval(function () {
      var s = Math.floor((Date.now() - started) / 1000);
      label.textContent = Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
      if (s >= 300) { stopRec(true); closeSheet(); }
    }, 500);
    var current = rec;
    r.ondataavailable = function (e) { parts.push(e.data); };
    r.onstop = function () {
      clearInterval(timer); stopTracks();
      if (current.keep) store(new Blob(parts, {type: r.mimeType}), {type: 'audio', fileName: 'Pesan suara'});
    };
    r.start();
    sheet([label, btn('Kirim', function () { stopRec(true); closeSheet(); }, 'primary'), btn('Batal', function () { stopRec(false); closeSheet(); })]);
  }).catch(function () { toast('Mikrofon tidak bisa dipakai. Izinkan akses mikrofon.'); });
}
function stopRec(keep) {
  if (!rec) return;
  rec.keep = keep; rec.r.stop(); rec = null;
}

// ---- QR ----
function stopCam() { if (cam) { cam.getTracks().forEach(function (t) { t.stop(); }); cam = null; } }
function decode(source, w, h) {
  var scale = Math.min(1, 800 / Math.max(w, h)), c = el('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  var g = c.getContext('2d');
  g.drawImage(source, 0, 0, c.width, c.height);
  var found = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  return found ? found.data : null;
}
function readImage(f) {
  if (!f) return;
  createImageBitmap(f).then(function (img) { addFriend(decode(img, img.width, img.height)); })
    .catch(function () { toast('Gambar tidak bisa dibaca.'); });
}
function addFriend(text) {
  var m = /^(?:fa|zee)send:2:([0-9a-f-]{36}):/.exec(text || '');
  if (!m) return toast('Itu bukan QR FASEND versi online.');
  var id = m[1];
  if (id === S.me.id) { go('chats'); return toast('Itu QR kamu sendiri.'); }
  go('chats');
  sync(true).then(function () {
    var c = contact(id);
    if (c && c.accepted) return openChat(id);
    if (c && c.incoming) return api('PATCH', '/rest/v1/friendships?' + match(id), {accepted: true})
      .then(function () { return sync(true); }).then(function () { openChat(id); });
    if (c) return toast('Permintaan sudah dikirim. Tunggu temanmu menerima.');
    var request = function () {
      return api('POST', '/rest/v1/friendships', {requester: S.me.id, addressee: id})
        .then(function () { return sync(true); })
        .then(function () { toast('Permintaan terkirim. Temanmu harus menekan Terima.'); });
    };
    // gagal membaca daftar blokir (SQL v0.3 belum dijalankan) tidak menghalangi permintaan
    return api('GET', '/rest/v1/blocks?select=blocked&blocked=eq.' + id).catch(function () { return []; }).then(function (rows) {
      if (!rows.length) return request();
      confirmSheet('Kamu memblokir orang ini. Buka blokir dan kirim permintaan?', 'Buka blokir', function () {
        closeSheet(); unblock(id).then(request).catch(oops);
      });
    });
  }).catch(oops);
}

render();
sync(true);
