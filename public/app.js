'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icons = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  music:
    'M9 18V5l12-2v13 M9 9l12-2 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  tickets: 'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4z M14 5v2m0 4v2m0 4v2',
  ranks: 'M4 4h16v4c0 5-4 8-8 8s-8-3-8-8V4 M12 16v4m-4 0h8 M4 6H1q0 6 5 6m14-6h3q0 6-5 6',
  meeting: 'M3 5h18v16H3z M3 10h18 M8 3v4m8-4v4 M8 15h.1m4 0h.1m4 0h.1',
  social: 'M4 17h16l-2-4V9a6 6 0 1 0-12 0v4z M10 20q2 3 4 0 M12 2v1',
  general:
    'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10 M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  users: 'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M3 21v-2q0-5 8-5t8 5v2M18 4q5 4 0 7m2 4q3 1 3 5',
  voice: 'M3 15v-4a9 9 0 0 1 18 0v4M3 13h4v8H5q-2 0-2-2zM21 13h-4v8h2q2 0 2-2z',
  arrow: 'm9 6 6 6-6 6',
  right: 'M4 12h16m-6-6 6 6-6 6',
  reload: 'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
  logout: 'M10 4H4v16h6 M10 12h11m-5-5 5 5-5 5',
  play: 'M7 4v16l13-8z',
  pause: 'M7 5h3v14H7z M15 5h3v14h-3z',
  skip: 'M5 5v14l11-7z M19 5v14',
  stop: 'M5 5h14v14H5z',
  repeat: 'm15 3 3 3-3 3M18 6H7q-4 0-4 4v2m6 9-3-3 3-3m-3 3h11q4 0 4-4v-2',
  shuffle: 'M3 6h3q2 0 6 6t6 6h3m-3-3 3 3-3 3 M3 18h3q1 0 4-4m4-5q2-3 4-3h3m-3-3 3 3-3 3',
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8m3-11q7 7 0 14',
  x: 'm6 6 12 12M6 18 18 6',
  plus: 'M5 12h14M12 5v14',
  up: 'M12 20V4m-6 6 6-6 6 6',
  check: 'm4 12 5 5L20 6',
  system: 'M3 5h18v6H3z M3 14h18v6H3z M6 8h.1M6 17h.1',
  send: 'M3 3l18 9-18 9 3-9zM6 12h15',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2',
  queue: 'M3 5h18M3 12h10M3 19h8M17 12l5 4-5 4z',
};
function icon(k) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[k] || icons.general}"/></svg>`;
}
const logo = `<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path id="antler" d="M18 25 8 18 3 8M10 4l1 9 6 6M6 14l7 1M16 8l1 8M26 25l10-7 5-10M34 4l-1 9-6 6m11-5-7 1m-3-7-1 8"/><path fill="currentColor" stroke="none" d="m13 21 6 2 3-6 3 6 6-2-4 11-2 7-3 2-3-2-2-7z"/><path stroke="#17181c" d="m18 28 2 2m6-2-2 2"/></svg>Baratheon`;
function artwork() {
  const trees = Array.from({ length: 24 }, (_, i) => {
    const h = (Math.sin(i * 6.44) * 12 + 17) * 0.68 + Math.abs(12 - i) * 2.5;
    return `<path transform="translate(${i * 5} 122) scale(${h / 50})" d="M0-50 -6-32 -3-33 -10-22 -5-23 -14-8 -7-10 -15 0H15L7-10 14-8 5-23 10-22 3-33 6-32Z"/>`;
  }).join('');
  return `<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#a94136"/><stop offset=".5" stop-color="#ffad50"/><stop offset="1" stop-color="#ffe5a1"/></linearGradient></defs>
  <rect width="120" height="120" fill="url(#sky)"/><circle cx="67" cy="49" r="29" fill="#ffe0a0"/>
  <path fill="#bd5639" d="m0 50 21 8 24-10 13 11 17 4 22-15 9 3 14-9v78H0Z"/>
  <path fill="#8b3b32" d="m0 37 12 13 6 2 11 13 15-2 14 10 23-9 9-1 16-9 14-4v70H0Z"/>
  <path fill="#502633" d="m0 63 12 1 21 11 30 5 10-5 21-3 26-19v67H0Z"/>
  <path fill="#251a25" d="m0 70 27 11 35 13 27-13 18-3 13-5v47H0Z"/><g fill="#14131c">${trees}</g>
  <path stroke="#46222a" fill="none" stroke-width="1.3" d="M26 28q4 0 6 3 1-4 6-5m-1 12q3-1 5 2 0-3 4-4m32-20q4 0 5 3 1-3 5-4"/></svg>`;
}
const pages = {
  home: ['Genel bakış', 'Sunucunda şu anda neler oluyor?'],
  music: ['Müzik', 'Ses kanalını, çalan parçayı ve sırayı yönet.'],
  tickets: ['Ticket yönetimi', 'Özel destek kanallarını ve talepleri yönet.'],
  ranks: ['Tik ve rütbe', 'Üyelere tik ver, tik sil veya rütbe ata.'],
  meeting: ['Toplantılar', 'Türkiye saatine göre yoklama planla.'],
  social: ['Bildirimler', 'YouTube ve TikTok paylaşımlarını yönet.'],
  general: ['Sunucu ayarları', 'Yönetici rollerini, izinleri ve kanal korumasını yapılandır.'],
};
const demo = !!window.demoRequest;
let S,
  page,
  tab,
  toastTimer,
  seq = 0,
  busy = false;
const num = (n) => Number(n).toLocaleString('tr-TR');
const clock = (t) =>
  new Date(t).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Istanbul',
  });
const date = (t) =>
  new Date(t).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Istanbul',
  });
const age = (t) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1
    ? 'Şimdi'
    : m < 60
      ? m + ' dk önce'
      : m < 1440
        ? Math.floor(m / 60) + ' sa önce'
        : date(t);
};
const secs = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
const nameOf = (type, id) => S.options[type].find((x) => x.id === id)?.name || '—';
const avatar = (name, i) =>
  `<span class="avatar ${['amber', 'purple', 'mint', 'blue', 'rose'][i % 5]}">${esc(name.slice(0, 2).toLocaleUpperCase('tr'))}</span>`;
const go = (url, label) => `<a class="text" href="#${url}">${label}${icon('right')}</a>`;
const btn = (action, title, k, kind = 'icon', data = '') =>
  `<button type="button" class="${kind}" title="${esc(title)}" aria-label="${esc(title)}" data-act="${action}" data-id="${esc(data)}">${icon(k)}${kind.startsWith('icon') || kind.includes('play') ? '' : esc(title)}</button>`;
const head = (title, right = '') => `<div class="spread boxhead"><h2>${title}</h2>${right}</div>`;
const empty = (ico, msg) => `<div class="blank">${icon(ico)}${msg}</div>`;
const count = (n) => `<span class="count">${n}</span>`;
function layout() {
  const route = location.hash.slice(1).split('/');
  page = Object.hasOwn(pages, route[0]) ? route[0] : 'home';
  tab = route[1] || '';
  const g = S.guild;
  $('#server').innerHTML =
    `<div class="row">${avatar(g.name, 0)}<div class="grow"><strong class="ellipsis">${esc(g.name)}</strong><small>Discord sunucusu</small></div></div>`;
  $('nav').innerHTML = Object.keys(pages)
    .map(
      (k) =>
        `${k === 'home' ? '<div class="eyebrow">Yönetim</div>' : k === 'ranks' ? '<div class="eyebrow">Sunucu</div>' : ''}<a class="nav ${k === page ? 'active' : ''}" href="#${k}">${icon(k)}${k === 'tickets' ? 'Ticket’lar' : pages[k][0]}${k === 'tickets' && S.tickets.length ? '<b>' + S.tickets.length + '</b>' : ''}</a>`,
    )
    .join('');
  $('#crumb').innerHTML = 'Kontrol paneli ' + icon('arrow') + ' <b>' + pages[page][0] + '</b>';
  $('#tools').innerHTML =
    `${demo ? '<span class="badge amber">Önizleme</span>' : ''}<span class="ok"><i class="dot"></i> ${demo ? 'Demo' : 'Çevrimiçi'}</span><span class="muted latency">${g.ping >= 0 ? g.ping + ' ms' : ''}</span>${btn('refresh', 'Yenile', 'reload')}${demo ? '' : btn('logout', 'Çıkış yap', 'logout')}`;
  $('#foot').innerHTML =
    `<div class="row"><span class="tile mint">${icon('system')}</span><div class="grow"><strong class="ellipsis">${esc(g.bot)}</strong><small>${esc(g.storage)}</small></div></div>`;
}
function player(short = false) {
  const m = S.music,
    t = m.current,
    paused = m.status === 'paused',
    loading = ['buffering', 'autopaused', 'idle'].includes(m.status);
  const status = !S.settings.music.enabled
    ? 'Kapalı'
    : !t
      ? 'Hazır'
      : paused
        ? 'Duraklatıldı'
        : m.phase || loading
          ? esc(m.phase || 'Hazırlanıyor')
          : 'Şimdi çalıyor';
  const wave = Array.from(
    { length: 66 },
    (_, i) =>
      `<i style="height:${16 + Math.round(80 * Math.abs(Math.sin(i * 1.35) * Math.cos(i * 0.17)))}%"></i>`,
  ).join('');
  return `<section class="box player">${head('Müzik çalar', short ? go('music', 'Müziği yönet') : `<span class="badge amber">${icon('voice')} ${esc(nameOf('voice', m.voice))}</span>`)}
  <div class="body"><div class="album">${artwork()}<div class="grow"><span class="eyebrow">${status}</span>
  <h2 class="ellipsis" title="${esc(t?.title)}">${esc(t?.title || 'Sıra boş')}</h2>
  <p class="ellipsis">${t ? (t.kind === 'soundcloud' ? 'SoundCloud · ' : t.kind === 'audius' ? 'Audius · ' : '') + esc(t.by) + ' ekledi' + (short ? ' · ' + esc(nameOf('voice', m.voice)) : '') : 'Çalmak için bir şarkı ekle.'}</p></div></div>
  ${m.error ? `<div class="callout">${esc(m.error)}</div>` : ''}
  <div class="row"><div class="wave ${!t || paused ? 'paused' : ''}">${wave}</div><small>${secs(m.seconds)}</small></div>
  <div class="controls"><div class="row">${btn('m-shuffle', 'Karıştır', 'shuffle')}
  ${btn('m-stop', 'Durdur ve sırayı temizle', 'stop')}
  ${t ? btn(paused ? 'm-resume' : 'm-pause', paused ? 'Devam' : 'Duraklat', paused ? 'play' : 'pause', 'primary play') : '<a class="btn primary play" aria-label="Parça ekle" href="#music/add">' + icon('plus') + '</a>'}
  ${btn('m-skip', 'Parçayı atla', 'skip')}${btn('m-repeat', 'Tekrar · ' + { one: 'Parça', off: 'Kapalı', all: 'Sıra' }[m.repeat], 'repeat', 'icon ' + (m.repeat === 'off' ? '' : 'on'))}${m.repeat === 'one' ? '<small>1</small>' : ''}</div>
  <div class="volume">${icon('volume')}<input id="volume" aria-label="Ses düzeyi" type="range" min="0" max="150" value="${m.volume}"><span id="vol">${m.volume}%</span></div></div></div></section>`;
}
function ticketList(short = false, closed = false) {
  const items = closed ? S.closed : S.tickets;
  return `<section class="box">${head((closed ? 'Kapanan talepler' : 'Açık ticket’lar') + count(items.length), short ? go('tickets', 'Tümünü gör') : !closed ? go('tickets/settings', 'Panel ayarları') : '')}
    ${
      items
        .slice(0, short ? 3 : 100)
        .map(
          (t, i) => `<div class="entry">${avatar(t.name, i)}
    <div class="grow"><strong class="ellipsis">${esc(t.subject)}</strong><p class="ellipsis">#${String(t.number).padStart(4, '0')} · ${esc(t.name)}</p></div>
    ${!short ? `<small class="secondaryInfo">${age(t.closedAt || t.time)}</small>` : ''}
    <span class="badge ${closed ? 'rose' : t.assigned ? 'mint' : 'amber'}">${closed ? 'Kapandı' : t.assigned ? 'İşlemde' : 'Bekliyor'}</span>
    ${closed ? '' : btn('open', 'Talebi görüntüle', 'arrow', 'icon', t.id)}</div>`,
        )
        .join('') ||
      empty(
        'tickets',
        closed
          ? 'Henüz kapatılan talep yok.'
          : S.settings.tickets.enabled
            ? 'Açık talep yok.'
            : go('tickets/settings', 'Ticket sistemini kur'),
      )
    }
  </section>`;
}
function overview() {
  const g = S.guild;
  const stats = [
    ['users', 'Toplam üye', num(g.count), 'amber'],
    ['voice', 'Sesteki üyeler', num(g.inVoice), 'purple'],
    ['tickets', 'Açık ticket', S.tickets.length, 'mint'],
    ['queue', 'Sıradaki parça', S.music.queue.length, 'blue'],
  ];
  return `<div class="stack">
  ${g.storage === 'Geçici dosya' ? '<div class="callout">Veriler geçici dosyada. Kalıcı kayıt için Render’a DATABASE_URL ekle veya kalıcı disk bağla.</div>' : ''}
  <div class="stats">${stats.map(([k, label, value, col]) => `<div class="box stat"><div class="row"><span class="tile ${col}">${icon(k)}</span>${label}</div><strong>${value}</strong></div>`).join('')}</div>
  <div class="grid">${player(true)}${ticketList(true)}</div>
  <section class="box">${head('Son hareketler', `<small>${demo ? 'Örnek veriler' : 'Son güncelleme · ' + clock(Date.now())}</small>`)}
  ${
    S.activity
      .slice(0, 6)
      .map(
        (a) =>
          `<div class="entry"><span class="tile ${{ music: 'purple', tickets: 'mint', ranks: 'amber' }[a.kind] || 'blue'}">${icon(a.kind)}</span><div class="grow ellipsis">${esc(a.text)}</div><small>${age(a.time)}</small></div>`,
      )
      .join('') || empty('clock', 'Henüz hareket yok.')
  }</section></div>`;
}
function tabs(pairs, current) {
  return (
    '<div class="tabs">' +
    pairs
      .map(
        ([k, v]) =>
          `<a class="${current === k ? 'active' : ''}" href="#${page}${k ? '/' + k : ''}">${v}</a>`,
      )
      .join('') +
    '</div>'
  );
}
function field(k, label, v = '', attrs = '', type = 'text', cl = '') {
  return `<label class="${cl}">${label}<input type="${type}" name="${k}" value="${esc(v)}" ${attrs}></label>`;
}
function input(k, label, attrs = '', type = 'text', cl = '') {
  return field(k, label, S.settings[page][k], attrs, type, cl);
}
function area(k, label, max = 2000) {
  return `<label class="full">${label}<textarea required name="${k}" maxlength="${max}">${esc(S.settings[page][k])}</textarea></label>`;
}
function toggles(xs) {
  return Object.entries(xs)
    .map(
      ([k, v]) =>
        `<label class="switch"><input type="checkbox" name="${k}" ${S.settings[page][k] ? 'checked' : ''}>${v}</label>`,
    )
    .join('');
}
function select(k, label, values, first = '', current = S.settings[page]?.[k] || '', multi = false) {
  const all = Array.isArray(values) ? values : S.options[values];
  const selected = multi ? current : [current];
  const rows = all.map((x) => (typeof x === 'string' ? { id: x, name: x } : x));
  for (const id of selected)
    if (id && !rows.some((x) => x.id === id)) rows.push({ id, name: 'Bulunamadı · ' + id });
  return `<label>${label}<select name="${k}" ${multi ? 'multiple' : !first ? 'required' : ''}>${multi ? '' : `<option value="">${first || 'Seç…'}</option>`}${rows.map((o) => `<option value="${esc(o.id)}" ${selected.includes(o.id) ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>`;
}
const finish = (title = 'Kaydet', ic = 'check') =>
  `</div><div class="end"><button class="primary">${icon(ic)}${title}</button></div></form>`;
const form = (key, title) => `<form class="box" data-form="${key}">${head(title)}<div class="fields">`;
function musicPage() {
  const settings = tab === 'settings';
  const nav = tabs(
    [
      ['', 'Oynatıcı'],
      ['settings', 'Müzik ayarları'],
    ],
    settings ? 'settings' : '',
  );
  if (settings)
    return (
      nav +
      form('settings', 'Oynatma ve izinler') +
      toggles({
        enabled: 'Müzik sistemi',
        everyoneAdd: 'Herkes parça ekleyebilsin',
        youtube: 'YouTube',
        audius: 'Audius ve yedek arama',
        soundcloud: 'SoundCloud ve yedek arama',
        attachments: 'Discord ses dosyaları',
        announce: 'Çalan parçayı duyur',
      }) +
      '<p class="full">DJ rolü seçilirse oynatıcıyı DJ ve yönetim kontrol eder. Rol seçilmezse aynı ses kanalındaki üyeler kontrol edebilir.</p>' +
      select('dj', 'DJ rolü', 'roles', 'Sınır yok') +
      select('text', 'Komut ve duyuru kanalı', 'text', 'Komutun yazıldığı kanal') +
      select('voice', 'Ses kanalı', 'voice', 'Üyenin bulunduğu kanal') +
      input('volume', 'Varsayılan ses (%)', 'required min="0" max="150"', 'number') +
      input('maxQueue', 'En fazla parça (çalan dahil)', 'required min="1" max="100"', 'number') +
      input('idle', 'Boşta bekleme (sn)', 'required min="10" max="1800"', 'number') +
      finish()
    );
  return (
    nav +
    `<div class="stack">${S.settings.music.enabled ? '' : '<div class="callout">Müzik kapalı. Müzik ayarlarından açabilirsin.</div>'}
    <div class="grid"><div id="livePlayer">${player()}</div><form class="box" data-form="add">${head('Parça ekle')}
    <div class="stack">${select('voice', 'Ses kanalı', 'voice', '', S.music.voice || S.settings.music.voice)}
    ${field('query', 'Şarkı adı veya bağlantı', '', 'required maxlength="2500" placeholder="Şarkı ara veya bağlantı yapıştır"')}
    <p>Şarkı adı, YouTube videosu veya listesi, SoundCloud ya da Discord ses dosyası bağlantısı kullanabilirsin.</p>
    <div class="row"><button class="primary">${icon('plus')}Sıraya ekle</button>
    <button name="test" formnovalidate title="Seçili kanalda iki kısa nota çal">${icon('volume')}Ses testi</button></div></div></form></div>
    <div id="liveQueue">${queue()}</div></div>`
  );
}
function queue() {
  return `<section class="box">${head('Çalma sırası' + count(S.music.queue.length), `<small>Tekrar · ${{ off: 'Kapalı', one: 'Parça', all: 'Sıra' }[S.music.repeat]}</small>`)}
  ${S.music.queue.map((t, i) => `<div class="entry"><span class="tile purple">${i + 1}</span><div class="grow"><strong class="ellipsis">${esc(t.title)}</strong><p>${esc(t.by)}</p></div>${i ? btn('m-up', 'Yukarı taşı', 'up', 'icon', t.id) : ''}${btn('m-remove', 'Sıradan çıkar', 'x', 'icon', t.id)}</div>`).join('') || empty('queue', 'Sırada bekleyen parça yok.')}</section>`;
}
function ticketPage() {
  const nav = tabs(
    [
      ['', 'Açık talepler'],
      ['settings', 'Panel ayarları'],
      ['closed', 'Geçmiş'],
    ],
    tab,
  );
  if (tab !== 'settings')
    return nav + '<div id="liveTickets">' + ticketList(false, tab === 'closed') + '</div>';
  return (
    nav +
    `<div class="grid"><div>${form('settings', 'Ticket ayarları')}
    ${toggles({ enabled: 'Yeni talep kabul et', ownerClose: 'Talep sahibi kapatabilsin', ping: 'Destek rolünü etiketle', transcript: 'Son 100 mesajı kaydet' })}
    ${select('support', 'Destek rolü', 'roles', 'Sadece yöneticiler') + select('panel', 'Panel kanalı', 'text', 'Kanal seç') + select('category', 'Kanal kategorisi', 'category', 'Kategori yok') + select('log', 'Özel kayıt kanalı', 'text', 'Kayıt kapalı')}
    <p class="full">Kayıt kanalını yalnızca destek ekibine aç. Destek rolü değişikliği yeni taleplere uygulanır.</p>
    ${input('prefix', 'Kanal adı ön eki', 'required pattern="[a-z0-9\\x2d]{1,24}"') + input('maxOpen', 'Kişi başı açık talep', 'required min="1" max="5"', 'number')}
    ${input('title', 'Panel başlığı', 'required maxlength="200"', 'text', 'full') + area('description', 'Açıklama')}
    ${field('subjects', 'Konular · virgülle ayır, en fazla 5', S.settings.tickets.subjects.join(', '), 'required', 'text', 'full')}
    ${
      input('button', 'Buton yazısı', 'required maxlength="70"') +
      select('style', 'Buton rengi', [
        { id: 'Primary', name: 'Mor' },
        { id: 'Secondary', name: 'Gri' },
        { id: 'Success', name: 'Yeşil' },
        { id: 'Danger', name: 'Kırmızı' },
      ])
    }
    ${input('color', 'Vurgu rengi', '', 'color') + area('welcome', 'Karşılama mesajı', 1500)}
    <p class="full">{uye}, {konu} ve {no} otomatik doldurulur.</p>
    </div><div class="end"><button>Kaydet</button><button name="publish" class="primary">${icon('send')}Kaydet ve yayımla</button></div></form></div>
    <div class="stack"><section class="box">${head('Discord önizlemesi')}<div id="preview"></div>
    <p>Yayımladığında seçtiğin kanaldaki destek mesajı oluşturulur veya güncellenir.</p></section>
    <div class="callout">Ticket kapandığında Discord kanalı silinir. Döküm açıksa son 100 mesaj özel kayıt kanalına iletilir.</div></div></div>`
  );
}
function preview() {
  const c = read($('form[data-form=settings]'));
  $('#preview').innerHTML =
    `<div class="discord" style="border-color:${esc(c.color)}"><h3>${esc(c.title)}</h3><p>${esc(c.description)}</p></div><div class="previewBtns">${c.subjects
      .slice(0, 5)
      .map(
        (s) =>
          `<span class="${esc(c.style)}">${esc(c.subjects.length === 1 ? c.button : (c.button + ' · ' + s).slice(0, 80))}</span>`,
      )
      .join('')}</div>`;
}
function generalPage() {
  return (
    form('settings', 'Erişim ve kanal koruması') +
    toggles({
      guard: 'Kanal koruması',
      kick: 'İzinsiz işlem yapan üyeyi at',
      ranksEnabled: 'Tik ve rütbe sistemi',
      meetingsEnabled: 'Toplantı planlama',
    }) +
    '<div class="callout full">Koruma, izin verilmeyen kanal değişikliklerini geri alır. Atma açıksa yetkisiz işlem yapan üye sunucudan çıkarılabilir. Yönetici rolü otomatik olarak korumadan muaf değildir.</div>' +
    select('staff', 'Yönetim rolleri', 'roles', '', S.settings.general.staff, true) +
    select(
      'guardRoles',
      'Kanal düzenleyebilen roller',
      'roles',
      '',
      S.settings.general.guardRoles,
      true,
    ) +
    '<p class="full">Birden çok rol için Ctrl veya ⌘ tuşuna basılı tut. Sunucu sahibi kanal korumasından muaftır.</p>' +
    select('log', 'Genel kayıt kanalı', 'text', 'Kayıt kapalı') +
    input('tag', '!brth ile sayılan etiket', 'required maxlength="8"') +
    finish() +
    (demo
      ? ''
      : '<div class="end"><a class="btn" href="/api/backup" download="data.json">Veri yedeğini indir</a></div><p>Yedek üye ve ticket bilgileri içerir. Özel bir yerde sakla.</p>')
  );
}
function ranksPage() {
  return `<div class="duo"><div>${form('rank', 'Üye işlemi')}
  ${field('uye', 'Üye kimliği', '', 'required inputmode="numeric" pattern="[0-9]{17,20}" placeholder="Discord kullanıcı kimliği"', 'text', 'full')}
  ${select(
    'action',
    'İşlem',
    [
      { id: 'tik-ver', name: 'Tik ver' },
      { id: 'tik-sil', name: 'Tik sil' },
      { id: 'terfi', name: 'Rütbe ata' },
    ],
    '',
    'tik-ver',
  )}
  ${field('miktar', 'Miktar', 1, 'min="1" max="50"', 'number') + select('rutbe', 'Rütbe', 'ranks', 'Rütbe seç')}
  ${field('sebep', 'Sebep', '', 'required maxlength="500"', 'text', 'full')}
  <p class="full">Elle atanan rütbe, tik değiştiğinde sabit kalır.</p>${finish('Uygula')}</div>
  <section class="box">${head('Tik sıralaması' + count(S.memberTotal))}${S.members.map((m, i) => `<div class="entry">${avatar(m.name, i)}<div class="grow"><strong class="ellipsis">${esc(m.name)}</strong><p>${esc(m.rank)}</p></div>${count(m.ticks)}${btn('choose', 'Üyeyi seç', 'arrow', 'icon', m.id)}</div>`).join('') || empty('users', 'Kayıtlı üye yok.')}<p>İlk 100 üye gösterilir.</p></section></div>`;
}
function rankFields() {
  const f = $('form[data-form=rank]'),
    manual = f.elements.action.value === 'terfi';
  f.elements.miktar.parentElement.hidden = manual;
  f.elements.rutbe.parentElement.hidden = !manual;
  f.elements.rutbe.required = manual;
}
function meetingPage() {
  const m = S.meeting;
  return m
    ? `<section class="box">${head(m.total == null ? 'Planlanan toplantı' : 'Canlı yoklama', btn('finish', 'Toplantıyı bitir', 'stop', 'danger'))}<h2>${esc(nameOf('voice', m.voiceId))}</h2><p>${date(m.start)} · ${clock(m.start)}</p>${m.total != null ? `<p>Katılan üye · ${m.seen} / ${m.total}</p>` : ''}</section>`
    : form('toplanti-planla', 'Yeni toplantı') +
        field(
          'tarih',
          'Tarih',
          new Date(Date.now() + 10800000).toISOString().slice(0, 10),
          'required',
          'date',
        ) +
        field('saat', 'Saat', '20:00', 'required', 'time') +
        select('ekip', 'Ekip rolü', 'roles') +
        select('ses', 'Ses kanalı', 'voice') +
        select('rapor', 'Yoklama kanalı', 'text') +
        finish('Toplantıyı planla', 'meeting');
}
function socialPage() {
  return (
    '<div class="duo"><div>' +
    form('settings', 'Otomatik bildirimler') +
    toggles({ enabled: 'Bildirimleri aç' }) +
    input('minutes', 'Kontrol aralığı (dk)', 'required min="2" max="120"', 'number') +
    select('channel', 'Bildirim kanalı', 'text', 'Seçilmedi') +
    input('youtube', 'YouTube kullanıcı adı', 'placeholder="@ olmadan"') +
    field(
      'tiktok',
      'TikTok hesapları · virgülle ayır',
      S.settings.social.tiktok.join(', '),
      '',
      'text',
      'full',
    ) +
    finish() +
    '</div><div>' +
    form('bildirim-gonder', 'Manuel paylaşım') +
    select(
      'platform',
      'Platform',
      [
        { id: 'youtube', name: 'YouTube' },
        { id: 'tiktok', name: 'TikTok' },
      ],
      '',
      'youtube',
    ) +
    field('kanal', 'Profil adı', '', 'maxlength="100"') +
    field('baslik', 'Başlık', '', 'maxlength="200"', 'text', 'full') +
    field(
      'baglanti',
      'Video bağlantısı',
      '',
      'required maxlength="1800" placeholder="https://"',
      'url',
      'full',
    ) +
    finish('Bildirimi gönder', 'send') +
    '</div></div>'
  );
}
function render() {
  layout();
  const views = {
    home: overview,
    music: musicPage,
    tickets: ticketPage,
    general: generalPage,
    ranks: ranksPage,
    meeting: meetingPage,
    social: socialPage,
  };
  $('main').innerHTML =
    `<div class="spread pageHead"><div><h1>${pages[page][0]}</h1><p>${pages[page][1]}</p></div><div class="date">${icon('meeting')}${date(Date.now())}</div></div>` +
    views[page]();
  if ($('#preview')) preview();
  if (page === 'ranks') rankFields();
  if (page === 'music' && tab === 'add') $('input[name=query]').focus();
}
function read(f) {
  const values = {};
  for (const el of f.elements) {
    const k = el.name;
    if (!k || el.tagName === 'BUTTON') continue;
    values[k] =
      el.type === 'checkbox'
        ? el.checked
        : el.multiple
          ? [...el.selectedOptions].map((x) => x.value)
          : el.type === 'number'
            ? el.valueAsNumber
            : ['subjects', 'tiktok'].includes(k)
              ? el.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : el.value;
  }
  return values;
}
function login(msg = '') {
  S = null;
  $('#shell').hidden = true;
  $('dialog').close();
  $('#auth').hidden = false;
  $('#loginError').textContent = msg;
  $('#login input').focus();
}
async function api(url, body) {
  if (demo) return window.demoRequest(url, body);
  const res = await fetch(
    '/api/' + url,
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Baratheon': 'panel' },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json().catch(() => ({ error: 'Sunucu yanıt vermedi.' }));
  if (res.status === 401 && url !== 'login') {
    login();
    throw Error('Oturum açmalısın.');
  }
  if (!res.ok) throw Error(data.error || 'İşlem yapılamadı.');
  return data;
}
function toast(text, error = false) {
  const el = $('#notice');
  ($('dialog').open ? $('dialog') : document.body).append(el);
  el.hidden = false;
  el.className = error ? 'error' : '';
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4300);
}
async function refresh(partial = false) {
  const key = ++seq;
  const state = await api('state');
  if (key !== seq) return;
  S = state;
  $('#auth').hidden = true;
  $('#shell').hidden = false;
  if (!partial || page === 'home' || (page === 'meeting' && S.meeting)) {
    render();
    if ($('dialog').open && $('.messages')) await messages($('dialog').dataset.id);
    return;
  }
  if (!$('#tools .ok')) layout();
  if ($('#livePlayer')) $('#livePlayer').innerHTML = player();
  if ($('#liveQueue')) $('#liveQueue').innerHTML = queue();
  if ($('#liveTickets')) $('#liveTickets').innerHTML = ticketList(false, tab === 'closed');
  if ($('dialog').open && $('.messages')) await messages($('dialog').dataset.id);
}
async function messages(id) {
  const data = await api('tickets/' + id + '/messages');
  const el = $('.messages');
  if (!el || $('dialog').dataset.id !== id) return;
  const end = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
  el.innerHTML =
    data.messages
      .map(
        (m) =>
          `<div><strong>${esc(m.name)}</strong> <small>${clock(m.time)}</small><p>${esc(m.text)}</p></div>`,
      )
      .join('') || '<p>Henüz mesaj yok.</p>';
  if (end) el.scrollTop = el.scrollHeight;
}
function closeDialog() {
  document.body.append($('#notice'));
  $('dialog').close();
}
async function openTicket(id) {
  const d = $('dialog'),
    t = S.tickets.find((x) => x.id === id);
  if (!t) return;
  closeDialog();
  d.dataset.id = id;
  d.innerHTML =
    head('#' + t.number + ' · ' + esc(t.subject), btn('dismiss', 'Pencereyi kapat', 'x')) +
    `<p>${esc(t.name)} · ${t.assigned ? 'Üstlenen ' + esc(t.assigned) : 'Bekliyor'}</p><div class="messages"></div>
    <form data-form="reply"><label>Yanıt<textarea required name="text" maxlength="1800" placeholder="Destek ekibi olarak yanıtla"></textarea></label>
    <div class="end">${t.assigned ? '' : btn('claim', 'Üstlen', 'check', '', id)}${btn('close', 'Kapat', 'x', 'danger', id)}<button class="primary">${icon('send')}Gönder</button></div></form>`;
  d.showModal();
  await messages(id);
}
async function task(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (err) {
    if (!S) login(err.message);
    else toast(err.message, true);
  } finally {
    busy = false;
  }
}
async function act(url, data = {}, partial = false) {
  const r = await api(url, data);
  await refresh(partial);
  toast(r.message);
}
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target,
    data = read(f),
    kind = f.dataset.form;
  task(async () => {
    if (f.id === 'login') {
      await api('login', data);
      f.reset();
      await refresh();
    } else if (kind === 'settings') {
      if (e.submitter?.name === 'publish') {
        if (
          !demo &&
          !confirm(
            'Ayarlar kaydedilecek ve Discord kanalına destek mesajı gönderilecek veya mevcut mesaj güncellenecek. Devam edilsin mi?',
          )
        )
          return;
        await api('settings/' + page, data);
        try {
          await act('tickets/publish');
        } catch (err) {
          throw Error('Kaydedildi. Yayımlanamadı. ' + err.message);
        }
      } else await act('settings/' + page, data);
    } else if (kind === 'add') {
      if (e.submitter?.name === 'test') await act('music/test', { voice: data.voice }, true);
      else {
        await act('music/add', data, true);
        f.elements.query.value = '';
      }
    } else if (kind === 'reply') {
      await act('tickets/reply', { ...data, id: $('dialog').dataset.id }, true);
      f.reset();
    } else {
      if (!demo && !confirm('Bu işlem Discord sunucusuna uygulanacak. Onaylıyor musun?')) return;
      await act('manage/' + (kind === 'rank' ? data.action : kind), data);
    }
  });
});
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-act]');
  if (!target) return;
  const { act: a, id } = target.dataset;
  task(async () => {
    if (a === 'logout') {
      await api('logout', {});
      login();
    } else if (a === 'refresh') await refresh();
    else if (a === 'dismiss') closeDialog();
    else if (a === 'choose') {
      const el = $('[name=uye]');
      el.value = id;
      el.focus();
    } else if (a === 'open') await openTicket(id);
    else if (a === 'claim') {
      await act('tickets/claim', { id }, true);
      await openTicket(id);
    } else if (
      a === 'close' &&
      confirm(
        'Talep kapatılacak ve Discord kanalı silinecek. ' +
          (S.settings.tickets.transcript
            ? 'Son 100 mesaj kayıt kanalına gönderilecek.'
            : 'Mesaj dökümü kapalı.') +
          ' Onaylıyor musun?',
      )
    ) {
      await api('tickets/close', { id });
      closeDialog();
      await refresh();
      toast('Talep kapatıldı.');
    } else if (a === 'finish' && confirm('Toplantı bitirilsin mi?')) await act('manage/toplanti-bitir');
    else if (a.startsWith('m-')) {
      if (a === 'm-stop' && !confirm('Sıra temizlensin ve bot ses kanalından ayrılsın mı?')) return;
      const repeat = { off: 'one', one: 'all', all: 'off' }[S.music.repeat];
      await act('music/' + a.slice(2), { id, repeat }, true);
    }
  });
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'volume') $('#vol').textContent = e.target.value + '%';
  if ($('#preview')) preview();
  if (e.target.name === 'action') rankFields();
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'volume')
    task(() => act('music/volume', { volume: e.target.valueAsNumber }, true));
});
$('dialog').addEventListener('close', () => {
  if ($('#notice')) document.body.append($('#notice'));
});
window.addEventListener('hashchange', () => {
  if (S) {
    closeDialog();
    render();
    window.scrollTo(0, 0);
  }
});
setInterval(async () => {
  if (!S || document.hidden || busy || document.activeElement?.id === 'volume') return;
  try {
    await refresh(true);
  } catch (err) {
    if (S)
      $('#tools').innerHTML =
        `<span class="warn">Bağlantı kesildi</span>${btn('refresh', 'Yenile', 'reload')}`;
  }
}, 7000);
$$('.brand').forEach((el) => (el.innerHTML = logo));
refresh().catch((e) => login(e.message === 'Oturum açmalısın.' ? '' : e.message));
