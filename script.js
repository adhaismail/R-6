// =====================================================================
// PENTING: Ganti nilai di bawah ini dengan URL Web App hasil deploy
// Apps Script Anda (Deploy > New deployment > Web app > Copy URL).
// Contoh: "https://script.google.com/macros/s/AKfycb.../exec"
// =====================================================================
const API_URL = "https://script.google.com/macros/s/AKfycbwpvKMJ-jbotimE09I2HOzSU224jROFkTg0D_SGnBvF_xIO5YGNTV2H1x8pM_Qv_7GT/exec";

// ====== STATIC DATA ======
var MACHINES = [
  'ILAPAK 1','ILAPAK 2','ILAPAK 3','ILAPAK 4','ILAPAK 5','ILAPAK 6','ILAPAK 7','ILAPAK 8',
  'ILAPAK 9','ILAPAK 10','ILAPAK 11','ILAPAK 12','SIG 5','SIG 6','UNIFILL A','UNIFILL B',
  'JINSUNG 1','JINSUNG 2','JINSUNG 3','JINSUNG 4','JINSUNG 5','CHIMEI 9','CHIMEI 12A',
  'CHIMEI 6A','CHIMEI 11A','CHIMEI 4B','CHIMEI 5A','CHIMEI 8A','CHIMEI 10A','TEMACH',
  'JAWCHUAN','STORAGE TANK RCL 3','MIXING TANK PHARMA','FBD GLATT','MIXING TANK HERBAL',
  'JIHCHENG 7','COSMEC','FBD JAWCHUAN','RCS 4','GRANULATOR','SUPER MIXER','WEEKLY REPORT'
];
var BULAN_LIST = [
  'Januari','Februari','Maret','April','Mei','Juni',
  'Juli','Agustus','September','Oktober','November','Desember'
];

var fotoSebelumFiles = [];
var fotoSesudahFiles = [];
var toggleState = { korelasiProduktivitas:null, korelasiHSE:null, korelasi5R:null };

// ====== LAZY-LOAD LIBRARI EKSTERNAL (Chart.js, jsPDF) ======
// Dulu ketiga library ini dimuat langsung di <head>/akhir <body> pada SETIAP
// kunjungan halaman, padahal Chart.js hanya dipakai di tab Dashboard dan
// jsPDF hanya dipakai saat tombol "Unduh PDF" diklik. Sekarang keduanya
// dimuat sekali saja, saat benar-benar dibutuhkan, sehingga tampilan awal
// (Formulir Baru) jadi jauh lebih cepat & ringan.
var _scriptLoadPromises = {};
function loadScriptOnce(src) {
  if (_scriptLoadPromises[src]) return _scriptLoadPromises[src];
  _scriptLoadPromises[src] = new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { resolve(); };
    s.onerror = function () { delete _scriptLoadPromises[src]; reject(new Error('Gagal memuat pustaka: ' + src)); };
    document.head.appendChild(s);
  });
  return _scriptLoadPromises[src];
}

function ensureChartJs() {
  return loadScriptOnce('https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.min.js');
}

function ensureJsPDF() {
  return loadScriptOnce('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js')
    .then(function () {
      return loadScriptOnce('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf-autotable.min.js');
    });
}

document.addEventListener('DOMContentLoaded', function () {
  populateSelects();
  populateDashboardStaticSelects();
  bindTabNav();
  bindToggleGroups();
  bindUploads();
  bindFormSubmit();
  bindOpenFormsUI();
  bindRiwayatFormsUI();
  bindDashboardUI();
  bindPhotoModal();
  startClock();
  enhanceSearchableSelects('#newForm');
  enhanceSearchableSelects('#dashboard');
});

// ====== POPULATE SELECTS ======
function populateSelects() {
  var bulanSel = document.getElementById('bulan');
  BULAN_LIST.forEach(function (b) {
    var opt = document.createElement('option');
    opt.value = b; opt.textContent = b;
    bulanSel.appendChild(opt);
  });

  var weekSel = document.getElementById('week');
  [1,2,3,4].forEach(function (w) {
    var opt = document.createElement('option');
    opt.value = w; opt.textContent = w;
    weekSel.appendChild(opt);
  });

  var mesinSel = document.getElementById('mesin');
  MACHINES.forEach(function (m) {
    var opt = document.createElement('option');
    opt.value = m; opt.textContent = m;
    mesinSel.appendChild(opt);
  });
}

// ====== CLOCK ======
function startClock() {
  function tick() {
    var now = new Date();
    var days = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
    var months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
    var dateStr = days[now.getDay()] + ', ' + now.getDate() + ' ' + months[now.getMonth()] + ' ' + now.getFullYear();
    var timeStr = ('0'+now.getHours()).slice(-2)+':'+('0'+now.getMinutes()).slice(-2)+':'+('0'+now.getSeconds()).slice(-2);
    document.getElementById('clockDate').textContent = dateStr;
    document.getElementById('clockTime').textContent = timeStr;
  }
  tick();
  setInterval(tick, 1000);
}

// ====== TAB NAV ======
function bindTabNav() {
  var tiles = document.querySelectorAll('.tab-tile');
  tiles.forEach(function (tile) {
    tile.addEventListener('click', function () {
      tiles.forEach(function (t) { t.classList.remove('active'); });
      tile.classList.add('active');
      var target = tile.getAttribute('data-tab');
      document.querySelectorAll('.panel').forEach(function (p) { p.classList.remove('active'); });
      document.getElementById(target).classList.add('active');
      if (target === 'formOpen') loadOpenForms();
      if (target === 'riwayatFormulir') loadRiwayatForms();
      if (target === 'dashboard') loadDashboardData();
    });
  });
}

// ====== TOGGLE GROUPS (Ya/Tidak) ======
function bindToggleGroups() {
  document.querySelectorAll('.toggle-group').forEach(function (group) {
    var groupName = group.getAttribute('data-group');
    group.querySelectorAll('.toggle-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        group.querySelectorAll('.toggle-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        toggleState[groupName] = btn.getAttribute('data-value');
      });
    });
  });
}

function resetToggleGroups() {
  document.querySelectorAll('.toggle-group').forEach(function (group) {
    group.querySelectorAll('.toggle-btn').forEach(function (b) { b.classList.remove('active'); });
  });
  toggleState = { korelasiProduktivitas:null, korelasiHSE:null, korelasi5R:null };
}

// ====== FILE UPLOAD ======
function bindUploads() {
  document.getElementById('fotoSebelum').addEventListener('change', function (e) {
    handleFiles(e.target.files, fotoSebelumFiles, 'previewSebelum');
    e.target.value = '';
  });
  document.getElementById('fotoSesudah').addEventListener('change', function (e) {
    handleFiles(e.target.files, fotoSesudahFiles, 'previewSesudah');
    e.target.value = '';
  });

  document.getElementById('noWR').addEventListener('input', function (e) {
    e.target.value = e.target.value.replace(/[^0-9]/g, '');
  });
  document.getElementById('editNoWR').addEventListener('input', function (e) {
    e.target.value = e.target.value.replace(/[^0-9]/g, '');
  });
}

function handleFiles(fileList, storeArray, previewId) {
  Array.prototype.forEach.call(fileList, function (file) {
    storeArray.push(file);
  });
  renderPreview(storeArray, previewId);
}

function renderPreview(storeArray, previewId) {
  var container = document.getElementById(previewId);
  container.innerHTML = '';
  storeArray.forEach(function (file, idx) {
    var thumb = document.createElement('div');
    thumb.className = 'preview-thumb';
    var img = document.createElement('img');
    img.src = URL.createObjectURL(file);
    var remove = document.createElement('div');
    remove.className = 'remove';
    remove.textContent = '✕';
    remove.addEventListener('click', function () {
      storeArray.splice(idx, 1);
      renderPreview(storeArray, previewId);
    });
    thumb.appendChild(img);
    thumb.appendChild(remove);
    container.appendChild(thumb);
  });
}

function fileToBase64Obj(file) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onload = function () {
      var result = reader.result;
      var base64 = result.split(',')[1];
      resolve({ name: file.name, mimeType: file.type, data: base64 });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ====== API HELPERS (fetch ke Apps Script Web App) ======
// Catatan: Content-Type dipaksa "text/plain" agar browser TIDAK mengirim
// preflight OPTIONS request (Apps Script tidak menghandle preflight dengan
// baik). Server (Code.gs) tetap mem-parse body sebagai JSON apa adanya.
function callApi(action, extra) {
  var body = Object.assign({ action: action }, extra || {});
  return fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
  }).then(function (res) { return res.json(); });
}

function callApiGet(action, extraParams) {
  var url = API_URL + (API_URL.indexOf('?') > -1 ? '&' : '?') + 'action=' + encodeURIComponent(action);
  if (extraParams) {
    Object.keys(extraParams).forEach(function (k) {
      url += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(extraParams[k]);
    });
  }
  return fetch(url).then(function (res) { return res.json(); });
}

// ====== CACHE DATA (stale-while-revalidate) ======
// Apps Script Web App terkenal lambat (bisa 1-5 detik per panggilan).
// Sebelumnya, SETIAP kali pindah tab (Formulir Open / Riwayat / Dashboard)
// aplikasi selalu menampilkan "Memuat data..." dan menunggu request baru,
// bahkan jika data yang sama baru saja diambil beberapa detik lalu.
// Riwayat & Dashboard bahkan memanggil endpoint yang SAMA (getAllForms)
// secara terpisah setiap kali dikunjungi.
//
// Sekarang: hasil disimpan di cache selama CACHE_TTL_MS. Saat tab dibuka,
// data lama (jika ada) langsung ditampilkan tanpa jeda, lalu diperbarui
// diam-diam di latar belakang jika sudah kedaluwarsa. Tombol "Refresh"
// selalu memaksa ambil data terbaru.
var CACHE_TTL_MS = 45000;
var _dataCache = {
  openForms: { data: null, ts: 0, promise: null },
  allForms: { data: null, ts: 0, promise: null }
};

function invalidateFormsCache() {
  _dataCache.openForms.data = null;
  _dataCache.openForms.ts = 0;
  _dataCache.allForms.data = null;
  _dataCache.allForms.ts = 0;
}

// entry: 'openForms' -> action 'getOpenForms', 'allForms' -> action 'getAllForms'
// (Riwayat & Dashboard berbagi entry 'allForms' yang sama, jadi kalau salah
// satu sudah memuat data, yang lain tidak perlu memanggil server lagi.)
function fetchFormsCached(entryKey, action, force) {
  var entry = _dataCache[entryKey];
  var isFresh = entry.data && (Date.now() - entry.ts) < CACHE_TTL_MS;
  if (isFresh && !force) {
    return Promise.resolve({ data: entry.data, fromCache: true });
  }
  if (entry.promise) {
    return entry.promise.then(function (data) { return { data: data, fromCache: false }; });
  }
  entry.promise = callApiGet(action).then(function (list) {
    entry.promise = null;
    if (list && list.success !== false) {
      entry.data = list;
      entry.ts = Date.now();
    }
    return list;
  }).catch(function (err) {
    entry.promise = null;
    throw err;
  });
  return entry.promise.then(function (data) { return { data: data, fromCache: false }; });
}

// ====== SUBMIT NEW FORM ======
function bindFormSubmit() {
  document.getElementById('newForm').addEventListener('submit', function (e) {
    e.preventDefault();

    var form = document.getElementById('newForm');
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    if (!toggleState.korelasiProduktivitas || !toggleState.korelasiHSE || !toggleState.korelasi5R) {
      showToast('error', 'Mohon pilih Ya/Tidak pada semua pertanyaan korelasi.');
      return;
    }
    if (!API_URL || API_URL.indexOf('PASTE_URL') > -1) {
      showToast('error', 'API_URL belum diatur di script.js. Deploy Apps Script lalu isi URL-nya.');
      return;
    }

    var submitBtn = document.getElementById('submitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = '⏳ Mengirim...';

    Promise.all([
      Promise.all(fotoSebelumFiles.map(fileToBase64Obj)),
      Promise.all(fotoSesudahFiles.map(fileToBase64Obj))
    ]).then(function (results) {
      var payload = {
        tanggal: document.getElementById('tanggal').value,
        bulan: document.getElementById('bulan').value,
        week: document.getElementById('week').value,
        mesin: document.getElementById('mesin').value,
        namaOperator: document.getElementById('namaOperator').value,
        jenisTag: document.getElementById('jenisTag').value,
        klasifikasi: document.getElementById('klasifikasi').value,
        temuan: document.getElementById('temuan').value,
        korelasiProduktivitas: toggleState.korelasiProduktivitas,
        korelasiHSE: toggleState.korelasiHSE,
        korelasi5R: toggleState.korelasi5R,
        fotoSebelum: results[0],
        fotoSesudah: results[1],
        penanggulangan: document.getElementById('penanggulangan').value,
        noWR: document.getElementById('noWR').value,
        tanggalPerbaikan: document.getElementById('tanggalPerbaikan').value,
        status: document.getElementById('status').value
      };

      return callApi('submitNewForm', { payload: payload });
    }).then(function (res) {
      submitBtn.disabled = false;
      submitBtn.textContent = '📨 Kirim Laporan';
      if (res.success) {
        showToast('success', 'Laporan berhasil dikirim!');
        invalidateFormsCache();
        resetForm();
      } else {
        showToast('error', res.message || 'Gagal mengirim laporan.');
      }
    }).catch(function (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = '📨 Kirim Laporan';
      showToast('error', 'Terjadi kesalahan: ' + err.message);
    });
  });
}

function resetForm() {
  document.getElementById('newForm').reset();
  fotoSebelumFiles = [];
  fotoSesudahFiles = [];
  document.getElementById('previewSebelum').innerHTML = '';
  document.getElementById('previewSesudah').innerHTML = '';
  resetToggleGroups();
  syncSearchableSelects('#newForm');
}

// ====== OPEN FORMS LIST ======
function bindOpenFormsUI() {
  document.getElementById('refreshOpenBtn').addEventListener('click', function () { loadOpenForms(true); });
  document.getElementById('cancelEditBtn').addEventListener('click', closeEditModal);
  document.getElementById('saveEditBtn').addEventListener('click', saveEdit);
}

function loadOpenForms(force) {
  var container = document.getElementById('openListContainer');

  if (!API_URL || API_URL.indexOf('PASTE_URL') > -1) {
    container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>API_URL belum diatur di script.js.</div>';
    return;
  }

  // Tampilkan data cache (jika ada) langsung tanpa jeda loading,
  // lalu perbarui diam-diam di latar belakang jika perlu.
  var cached = _dataCache.openForms.data;
  if (cached && !force) {
    renderOpenForms(cached);
  } else {
    container.innerHTML = '<div class="loading">⏳ Memuat data...</div>';
  }

  fetchFormsCached('openForms', 'getOpenForms', force).then(function (res) {
    if (!res.fromCache) renderOpenForms(res.data);
  }).catch(function (err) {
    if (!cached) container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>Gagal memuat data: ' + err.message + '</div>';
  });
}

function renderOpenForms(list) {
  var container = document.getElementById('openListContainer');
  if (!list || list.success === false) {
    container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>' + ((list && list.message) || 'Gagal memuat data.') + '</div>';
    return;
  }
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="icon">✅</div>Tidak ada formulir berstatus Open saat ini.</div>';
    return;
  }
  container.innerHTML = '';
  list.forEach(function (item) {
    container.appendChild(buildFormItemElement(item, { showEdit: true }));
  });
}

// ====== RIWAYAT FORMULIR (DONE & OPEN) ======
function bindRiwayatFormsUI() {
  document.getElementById('refreshRiwayatBtn').addEventListener('click', function () { loadRiwayatForms(true); });
}

function loadRiwayatForms(force) {
  var container = document.getElementById('riwayatListContainer');

  if (!API_URL || API_URL.indexOf('PASTE_URL') > -1) {
    container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>API_URL belum diatur di script.js.</div>';
    return;
  }

  var cached = _dataCache.allForms.data;
  if (cached && !force) {
    renderRiwayatForms(cached);
  } else {
    container.innerHTML = '<div class="loading">⏳ Memuat data...</div>';
  }

  // Berbagi cache 'allForms' dengan Dashboard — kalau Dashboard baru saja
  // memuat data ini, Riwayat tidak perlu memanggil server lagi.
  fetchFormsCached('allForms', 'getAllForms', force).then(function (res) {
    if (!res.fromCache) renderRiwayatForms(res.data);
  }).catch(function (err) {
    if (!cached) container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>Gagal memuat data: ' + err.message + '</div>';
  });
}

function renderRiwayatForms(list) {
  var container = document.getElementById('riwayatListContainer');
  if (!list || list.success === false) {
    container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>' + ((list && list.message) || 'Gagal memuat data.') + '</div>';
    return;
  }
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="icon">🗂️</div>Belum ada riwayat formulir.</div>';
    return;
  }
  container.innerHTML = '';
  list.forEach(function (item) {
    // Di riwayat, tombol Edit hanya muncul untuk yang masih berstatus Open.
    container.appendChild(buildFormItemElement(item, { showEdit: item.status === 'Open' }));
  });
}

// ====== SHARED ITEM CARD (dipakai Formulir Open & Riwayat Formulir) ======
function buildFormItemElement(item, opts) {
  opts = opts || {};
  var el = document.createElement('div');
  el.className = 'open-item';
  el.setAttribute('data-tag', item.jenisTag || '');
  var tagBadgeClass = item.jenisTag === 'RED TAG' ? 'badge-tag-red' : 'badge-tag-white';
  var statusBadgeClass = item.status === 'Done' ? 'badge-done' : 'badge-open';
  var statusLabel = (item.status || '').toString().toUpperCase() || 'OPEN';

  el.innerHTML =
    '<div class="open-item-main">' +
      '<div class="open-item-top">' +
        '<span class="open-item-mesin">' + escapeHtml(item.mesin) + '</span>' +
        '<span class="badge ' + statusBadgeClass + '">' + escapeHtml(statusLabel) + '</span>' +
        '<span class="badge ' + tagBadgeClass + '">' + escapeHtml(item.jenisTag) + '</span>' +
        '<span class="badge badge-tag-white">' + escapeHtml(item.klasifikasi) + '</span>' +
      '</div>' +
      '<div class="open-item-meta">' + escapeHtml(item.tanggal) + ' &middot; ' + escapeHtml(item.namaOperator) + ' &middot; ' + escapeHtml(item.bulan) + ' W' + escapeHtml(String(item.week)) + '</div>' +
      '<div class="open-item-temuan">' + escapeHtml(item.temuan) + '</div>' +
      '<div class="open-item-photobtns">' +
        '<button type="button" class="btn-photo btn-photo-sebelum" data-photo-type="sebelum">📷 Foto Sebelum</button>' +
        '<button type="button" class="btn-photo btn-photo-sesudah" data-photo-type="sesudah">📷 Foto Sesudah</button>' +
      '</div>' +
    '</div>' +
    (opts.showEdit ?
      '<div class="open-item-actions">' +
        '<button type="button" class="btn-secondary edit-btn">✏️ Edit</button>' +
      '</div>' : '');

  el.querySelectorAll('.btn-photo').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openPhotoModal(item, btn.getAttribute('data-photo-type'), item.mesin);
    });
  });

  if (opts.showEdit) {
    el.querySelector('.edit-btn').addEventListener('click', function () {
      openEditModal(item);
    });
  }

  return el;
}

function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ====== EDIT MODAL ======
function openEditModal(item) {
  document.getElementById('editRowIndex').value = item.rowIndex;
  document.getElementById('editPenanggulangan').value = item.penanggulangan || '';
  document.getElementById('editNoWR').value = item.noWR || '';
  document.getElementById('editTanggalPerbaikan').value = item.tanggalPerbaikanInput || '';
  document.getElementById('editStatus').value = item.status || 'Open';
  document.getElementById('editModal').classList.add('active');
}

function closeEditModal() {
  document.getElementById('editModal').classList.remove('active');
}

function saveEdit() {
  var rowIndex = document.getElementById('editRowIndex').value;
  var updateObj = {
    penanggulangan: document.getElementById('editPenanggulangan').value,
    noWR: document.getElementById('editNoWR').value,
    tanggalPerbaikan: document.getElementById('editTanggalPerbaikan').value,
    status: document.getElementById('editStatus').value
  };

  if (!updateObj.penanggulangan || !updateObj.noWR || !updateObj.tanggalPerbaikan || !updateObj.status) {
    showToast('error', 'Semua field wajib diisi.');
    return;
  }

  var saveBtn = document.getElementById('saveEditBtn');
  saveBtn.disabled = true;
  saveBtn.textContent = '⏳ Menyimpan...';

  callApi('updateOpenForm', { rowIndex: Number(rowIndex), payload: updateObj })
    .then(function (res) {
      saveBtn.disabled = false;
      saveBtn.textContent = '💾 Simpan';
      if (res.success) {
        closeEditModal();
        showToast('success', 'Perubahan berhasil disimpan.');
        invalidateFormsCache();
        if (document.getElementById('formOpen').classList.contains('active')) loadOpenForms(true);
        if (document.getElementById('riwayatFormulir').classList.contains('active')) loadRiwayatForms(true);
      } else {
        showToast('error', res.message || 'Gagal menyimpan perubahan.');
      }
    })
    .catch(function (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = '💾 Simpan';
      showToast('error', 'Terjadi kesalahan: ' + err.message);
    });
}

// ====== PHOTO MODAL (tombol "Lihat Foto") & LIGHTBOX ======
var photoCache = {}; // { [id]: { sebelum: [...], sesudah: [...] } }

function bindPhotoModal() {
  document.getElementById('closePhotoModalBtn').addEventListener('click', closePhotoModal);
  document.getElementById('photoModal').addEventListener('click', function (e) {
    if (e.target.id === 'photoModal') closePhotoModal();
  });
  document.getElementById('lightboxCloseBtn').addEventListener('click', closeLightbox);
  document.getElementById('lightboxOverlay').addEventListener('click', function (e) {
    if (e.target.id === 'lightboxOverlay') closeLightbox();
  });
}

// openPhotoModal menerima OBJEK item (bukan cuma id) supaya bisa langsung
// memakai foto yang sudah disertakan bersama data formulir (lihat
// getAllForms di Code.gs — field fotoSebelum/fotoSesudah). Ini jalur
// UTAMA dan tidak butuh request tambahan sama sekali, sehingga tidak lagi
// bergantung pada ID formulir yang kadang gagal terbaca.
//
// Kalau item lama (dibuat sebelum sistem ini ada) sehingga tidak punya
// data foto yang disertakan (fotoSebelum/fotoSesudah bernilai null),
// baru fallback ke pemanggilan getFormPhotos(id) seperti sistem lama.
function openPhotoModal(item, type, mesinLabel) {
  var label = type === 'sebelum' ? 'Sebelum' : 'Sesudah';
  document.getElementById('photoModalTitle').textContent =
    '📷 Dokumentasi ' + label + (mesinLabel ? ' — ' + mesinLabel : '');
  document.getElementById('photoModal').classList.add('active');

  var body = document.getElementById('photoModalBody');
  var cacheKey = item.rowIndex;
  var embeddedKey = type === 'sebelum' ? 'fotoSebelum' : 'fotoSesudah';

  // Jalur utama: foto sudah tersedia langsung di data item.
  if (item[embeddedKey] !== null && item[embeddedKey] !== undefined) {
    renderPhotoGrid(item[embeddedKey]);
    return;
  }

  if (photoCache[cacheKey]) {
    renderPhotoGrid(photoCache[cacheKey][type]);
    return;
  }

  // Fallback untuk data lama: tidak ada ID formulir sama sekali berarti
  // memang tidak ada cara untuk menemukan foto (data dibuat sebelum sistem
  // ID/foto ini ada) — tampilkan pesan yang jelas alih-alih error teknis.
  if (!item.id) {
    body.innerHTML = '<div class="empty-state"><div class="icon">🗂️</div>Dokumentasi foto tidak tersedia untuk data ini.</div>';
    return;
  }

  body.innerHTML = '<div class="loading">⏳ Memuat foto...</div>';
  callApiGet('getFormPhotos', { id: item.id }).then(function (res) {
    if (!res || res.success === false) {
      body.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>' + escapeHtml((res && res.message) || 'Gagal memuat foto.') + '</div>';
      return;
    }
    photoCache[cacheKey] = { sebelum: res.sebelum || [], sesudah: res.sesudah || [] };
    renderPhotoGrid(photoCache[cacheKey][type]);
  }).catch(function (err) {
    body.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>Gagal memuat foto: ' + escapeHtml(err.message) + '</div>';
  });
}

function renderPhotoGrid(photos) {
  var body = document.getElementById('photoModalBody');
  if (!photos || photos.length === 0) {
    body.innerHTML = '<div class="empty-state"><div class="icon">🗂️</div>Tidak ada foto.</div>';
    return;
  }
  body.innerHTML = '<div class="photo-grid"></div>';
  var grid = body.querySelector('.photo-grid');
  photos.forEach(function (p) {
    var thumb = document.createElement('div');
    thumb.className = 'photo-grid-thumb';
    var img = document.createElement('img');
    img.src = p.url;
    img.alt = p.name || 'Dokumentasi';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    // Jika thumbnail resolusi w1000 gagal dimuat (mis. karena file besar),
    // coba turunkan ke resolusi lebih kecil agar tetap tampil.
    img.addEventListener('error', function () {
      if (!img.dataset.retried) {
        img.dataset.retried = '1';
        img.src = p.url.replace('&sz=w1000', '&sz=w400');
      } else {
        thumb.innerHTML = '<div class="photo-broken">⚠️ Gagal memuat</div>';
      }
    });
    var fullUrl = p.fullUrl || p.url;
    img.addEventListener('click', function () { openLightbox(fullUrl); });
    thumb.appendChild(img);
    grid.appendChild(thumb);
  });
}

function closePhotoModal() {
  document.getElementById('photoModal').classList.remove('active');
}

function openLightbox(url) {
  var img = document.getElementById('lightboxImg');
  img.referrerPolicy = 'no-referrer';
  img.src = url;
  document.getElementById('lightboxOverlay').classList.add('active');
}

function closeLightbox() {
  document.getElementById('lightboxOverlay').classList.remove('active');
  document.getElementById('lightboxImg').src = '';
}

// ====== TOAST ======
var toastTimeout;
function showToast(type, message) {
  var toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show ' + type;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(function () {
    toast.classList.remove('show');
  }, 3500);
}

// ====== SEARCHABLE CUSTOM SELECT ======
// Mengubah <select> yang punya lebih dari 2 opsi (di luar placeholder)
// menjadi dropdown kustom dengan kotak pencarian, tanpa mengubah cara
// form membaca nilainya (native <select> tetap ada, disembunyikan
// secara visual, dan selalu disinkronkan).

var ICON_CHEVRON = '<svg class="cselect-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
var ICON_SEARCH = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';

function enhanceSearchableSelects(scopeSelector) {
  var scope = document.querySelector(scopeSelector);
  if (!scope) return;
  scope.querySelectorAll('select').forEach(function (sel) {
    var realOptions = Array.prototype.filter.call(sel.options, function (o) { return !o.disabled; });
    if (realOptions.length <= 2) return; // hanya select dengan >2 opsi yang dapat pencarian
    buildSearchableSelect(sel);
  });
}

function buildSearchableSelect(sel) {
  var placeholderOpt = sel.querySelector('option[disabled]');
  var placeholderText = placeholderOpt ? placeholderOpt.textContent : 'Pilih';

  // Bungkus select asli dalam wrapper relatif, select disembunyikan
  // secara visual tapi tetap valid untuk required/checkValidity.
  var outer = document.createElement('div');
  outer.className = 'cselect-wrap';
  sel.parentNode.insertBefore(outer, sel);
  outer.appendChild(sel);
  sel.classList.add('sr-select');
  sel.tabIndex = -1;

  var cselect = document.createElement('div');
  cselect.className = 'cselect';

  var trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cselect-trigger';
  trigger.innerHTML =
    '<span class="cselect-value placeholder">' + escapeHtml(placeholderText) + '</span>' +
    ICON_CHEVRON;

  var panel = document.createElement('div');
  panel.className = 'cselect-panel';
  panel.innerHTML =
    '<div class="cselect-search">' + ICON_SEARCH + '<input type="text" placeholder="Cari ' + escapeHtml(placeholderText.replace(/^Pilih /i, '')) + '..."></div>' +
    '<ul class="cselect-options" role="listbox"></ul>';

  cselect.appendChild(trigger);
  cselect.appendChild(panel);
  outer.appendChild(cselect);

  var ul = panel.querySelector('.cselect-options');
  var searchInput = panel.querySelector('input');
  var valueSpan = trigger.querySelector('.cselect-value');

  function renderOptions(filter) {
    ul.innerHTML = '';
    var f = (filter || '').toLowerCase().trim();
    var any = false;
    Array.prototype.forEach.call(sel.options, function (o) {
      if (o.disabled) return;
      if (f && o.textContent.toLowerCase().indexOf(f) === -1) return;
      any = true;
      var li = document.createElement('li');
      li.className = 'cselect-option' + (o.value === sel.value ? ' selected' : '');
      li.setAttribute('role', 'option');
      li.textContent = o.textContent;
      li.addEventListener('click', function () {
        sel.value = o.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        syncTrigger();
        closePanel();
      });
      ul.appendChild(li);
    });
    if (!any) {
      var empty = document.createElement('li');
      empty.className = 'cselect-empty';
      empty.textContent = 'Tidak ditemukan';
      ul.appendChild(empty);
    }
  }

  function syncTrigger() {
    var opt = sel.options[sel.selectedIndex];
    if (opt && !opt.disabled && sel.value !== '') {
      valueSpan.textContent = opt.textContent;
      valueSpan.classList.remove('placeholder');
    } else {
      valueSpan.textContent = placeholderText;
      valueSpan.classList.add('placeholder');
    }
  }

  function openPanel() {
    document.querySelectorAll('.cselect.open').forEach(function (w) {
      if (w !== cselect) w.classList.remove('open');
    });
    cselect.classList.add('open');
    searchInput.value = '';
    renderOptions('');
    setTimeout(function () { searchInput.focus(); }, 0);
  }

  function closePanel() {
    cselect.classList.remove('open');
  }

  trigger.addEventListener('click', function (e) {
    e.stopPropagation();
    if (cselect.classList.contains('open')) closePanel(); else openPanel();
  });

  searchInput.addEventListener('input', function () {
    renderOptions(searchInput.value);
  });
  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closePanel(); trigger.focus(); }
  });
  panel.addEventListener('click', function (e) { e.stopPropagation(); });

  document.addEventListener('click', function (e) {
    if (!cselect.contains(e.target)) closePanel();
  });

  // Sinkronkan tampilan saat select asli direset dari luar (mis. form.reset())
  sel.addEventListener('cselect-sync', syncTrigger);

  syncTrigger();
}

function syncSearchableSelects(scopeSelector) {
  var scope = document.querySelector(scopeSelector);
  if (!scope) return;
  scope.querySelectorAll('select.sr-select').forEach(function (sel) {
    sel.dispatchEvent(new Event('cselect-sync'));
  });
}

// ====== DASHBOARD ======
var dashboardData = [];
var dashboardChart = null;
var dashChartPeriod = 'week';

function debounce(fn, wait) {
  var timer;
  return function () {
    var ctx = this, args = arguments;
    clearTimeout(timer);
    timer = setTimeout(function () { fn.apply(ctx, args); }, wait);
  };
}

// Isi opsi Mesin/Bulan/Week yang sifatnya statis, sekali saat halaman dimuat
function populateDashboardStaticSelects() {
  var mesinSel = document.getElementById('dashMesin');
  MACHINES.forEach(function (m) {
    var opt = document.createElement('option');
    opt.value = m; opt.textContent = m;
    mesinSel.appendChild(opt);
  });

  var bulanSel = document.getElementById('dashBulan');
  BULAN_LIST.forEach(function (b) {
    var opt = document.createElement('option');
    opt.value = b; opt.textContent = b;
    bulanSel.appendChild(opt);
  });

  var weekSel = document.getElementById('dashWeek');
  [1, 2, 3, 4].forEach(function (w) {
    var opt = document.createElement('option');
    opt.value = w; opt.textContent = 'Week ' + w;
    weekSel.appendChild(opt);
  });
}

// Isi opsi Tahun secara dinamis berdasarkan data yang benar-benar ada
function populateDashboardYearOptions(data) {
  var tahunSel = document.getElementById('dashTahun');
  var current = tahunSel.value;
  var years = {};
  data.forEach(function (item) {
    if (item.tahun) years[item.tahun] = true;
  });
  var sortedYears = Object.keys(years).sort(function (a, b) { return b - a; });

  tahunSel.innerHTML = '<option value="">Semua Tahun</option>';
  sortedYears.forEach(function (y) {
    var opt = document.createElement('option');
    opt.value = y; opt.textContent = y;
    tahunSel.appendChild(opt);
  });
  if (sortedYears.indexOf(current) > -1) tahunSel.value = current;
}

function bindDashboardUI() {
  document.getElementById('refreshDashboardBtn').addEventListener('click', function () { loadDashboardData(true); });
  document.getElementById('dashSearch').addEventListener('input', debounce(applyDashboardFilters, 200));

  ['dashMesin', 'dashBulan', 'dashWeek', 'dashTahun'].forEach(function (id) {
    document.getElementById(id).addEventListener('change', applyDashboardFilters);
  });

  document.getElementById('dashResetBtn').addEventListener('click', resetDashboardFilters);
  document.getElementById('dashDownloadPdfBtn').addEventListener('click', downloadDashboardPDF);

  document.querySelectorAll('.period-toggle .period-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.period-toggle .period-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      dashChartPeriod = btn.getAttribute('data-value');
      renderDashboardChart(getFilteredDashboardData());
    });
  });
}

function loadDashboardData(force) {
  var container = document.getElementById('dashListContainer');

  if (!API_URL || API_URL.indexOf('PASTE_URL') > -1) {
    container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>API_URL belum diatur di script.js.</div>';
    return;
  }

  // Chart.js dimuat sekali di sini, saat Dashboard benar-benar dibuka —
  // bukan di setiap halaman seperti sebelumnya.
  ensureChartJs().catch(function () { /* grafik akan tetap aman meski gagal dimuat */ });

  var cached = _dataCache.allForms.data;
  if (cached) {
    dashboardData = cached;
    populateDashboardYearOptions(dashboardData);
    applyDashboardFilters();
  } else {
    container.innerHTML = '<div class="loading">⏳ Memuat data...</div>';
  }

  // Berbagi cache 'allForms' dengan Riwayat Formulir.
  fetchFormsCached('allForms', 'getAllForms', force).then(function (res) {
    if (res.fromCache) return;
    var list = res.data;
    if (!list || list.success === false) {
      if (!cached) container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>' + escapeHtml((list && list.message) || 'Gagal memuat data.') + '</div>';
      return;
    }
    dashboardData = list;
    populateDashboardYearOptions(dashboardData);
    applyDashboardFilters();
  }).catch(function (err) {
    if (!cached) container.innerHTML = '<div class="empty-state"><div class="icon">⚠️</div>Gagal memuat data: ' + escapeHtml(err.message) + '</div>';
  });
}

function getFilteredDashboardData() {
  var searchTerm = (document.getElementById('dashSearch').value || '').toLowerCase().trim();
  var fMesin = document.getElementById('dashMesin').value;
  var fBulan = document.getElementById('dashBulan').value;
  var fWeek = document.getElementById('dashWeek').value;
  var fTahun = document.getElementById('dashTahun').value;

  return dashboardData.filter(function (item) {
    if (fMesin && item.mesin !== fMesin) return false;
    if (fBulan && item.bulan !== fBulan) return false;
    if (fWeek && String(item.week) !== String(fWeek)) return false;
    if (fTahun && String(item.tahun) !== String(fTahun)) return false;
    if (searchTerm) {
      var haystack = [item.mesin, item.namaOperator, item.temuan, item.klasifikasi, item.jenisTag, item.penanggulangan]
        .map(function (v) { return (v || '').toString().toLowerCase(); })
        .join(' ');
      if (haystack.indexOf(searchTerm) === -1) return false;
    }
    return true;
  });
}

function applyDashboardFilters() {
  var filtered = getFilteredDashboardData();
  renderDashboardCards(filtered);
  renderDashboardChart(filtered);
  renderDashboardList(filtered);
}

function resetDashboardFilters() {
  document.getElementById('dashSearch').value = '';
  document.getElementById('dashMesin').value = '';
  document.getElementById('dashBulan').value = '';
  document.getElementById('dashWeek').value = '';
  document.getElementById('dashTahun').value = '';
  syncSearchableSelects('#dashboard');
  applyDashboardFilters();
}

function getDashboardFilterLabels() {
  var mesin = document.getElementById('dashMesin').value;
  var bulan = document.getElementById('dashBulan').value;
  var week = document.getElementById('dashWeek').value;
  var tahun = document.getElementById('dashTahun').value;
  return {
    mesin: mesin || 'Semua Mesin',
    bulan: bulan || 'Semua Bulan',
    week: week ? ('Week ' + week) : 'Semua Week',
    tahun: tahun || 'Semua Tahun'
  };
}

// ----- Unduh PDF: tabel rekap 6 kategori sesuai filter yang sedang aktif -----
function downloadDashboardPDF() {
  var btn = document.getElementById('dashDownloadPdfBtn');
  var originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Menyiapkan PDF...';

  // jsPDF + autotable dimuat di sini, hanya saat tombol ini benar-benar
  // diklik — bukan di setiap halaman seperti sebelumnya.
  ensureJsPDF().then(function () {
    buildAndSaveDashboardPDF(btn, originalLabel);
  }).catch(function (err) {
    btn.disabled = false;
    btn.textContent = originalLabel;
    showToast('error', 'Gagal memuat library PDF: ' + err.message);
  });
}

function buildAndSaveDashboardPDF(btn, originalLabel) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    btn.disabled = false;
    btn.textContent = originalLabel;
    showToast('error', 'Library PDF belum siap. Pastikan koneksi internet aktif, lalu coba lagi.');
    return;
  }

  var filtered = getFilteredDashboardData();
  var counts = computeDashboardCounts(filtered);
  var filters = getDashboardFilterLabels();

  btn.textContent = '⏳ Membuat PDF...';

  try {
    var jsPDFCtor = window.jspdf.jsPDF;
    var doc = new jsPDFCtor({ unit: 'pt', format: 'a4' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('RTWT — Rekap Dashboard', 40, 46);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(110, 110, 110);
    var now = new Date();
    doc.text('Diunduh: ' + now.toLocaleString('id-ID'), 40, 64);

    doc.setTextColor(30, 30, 30);
    doc.setFontSize(10.5);
    doc.text('Filter yang diterapkan:', 40, 90);
    doc.setFont('helvetica', 'normal');
    doc.text([
      'Mesin  : ' + filters.mesin,
      'Bulan  : ' + filters.bulan,
      'Week   : ' + filters.week,
      'Tahun  : ' + filters.tahun
    ], 40, 106, { lineHeightFactor: 1.4 });

    var total = counts.redSOC + counts.redAbnormal + counts.redHTR +
      counts.whiteSOC + counts.whiteAbnormal + counts.whiteHTR;

    var rows = [
      ['Red Tag Mesin (SOC)', String(counts.redSOC)],
      ['Red Tag Mesin (Abnormal)', String(counts.redAbnormal)],
      ['Red Tag Mesin (HTR)', String(counts.redHTR)],
      ['White Tag Mesin (SOC)', String(counts.whiteSOC)],
      ['White Tag Mesin (Abnormal)', String(counts.whiteAbnormal)],
      ['White Tag Mesin (HTR)', String(counts.whiteHTR)],
      ['Total', String(total)]
    ];

    doc.autoTable({
      head: [['Kategori', 'Jumlah']],
      body: rows,
      startY: 172,
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 11, cellPadding: 8, textColor: [31, 41, 55] },
      headStyles: { fillColor: [147, 51, 234], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'center', cellWidth: 100 } },
      didParseCell: function (data) {
        if (data.section === 'body' && data.row.index === rows.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [243, 232, 255];
        }
      }
    });

    var nameParts = ['RTWT_Dashboard'];
    if (filters.mesin !== 'Semua Mesin') nameParts.push(filters.mesin.replace(/\s+/g, '_'));
    if (filters.bulan !== 'Semua Bulan') nameParts.push(filters.bulan);
    if (filters.week !== 'Semua Week') nameParts.push(filters.week.replace(/\s+/g, ''));
    if (filters.tahun !== 'Semua Tahun') nameParts.push(filters.tahun);
    var fileName = nameParts.join('_') + '.pdf';

    doc.save(fileName);
    showToast('success', 'PDF berhasil diunduh.');
  } catch (err) {
    showToast('error', 'Gagal membuat PDF: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = originalLabel;
  }
}

// ----- Kartu jumlah (6 kombinasi Jenis Tag x Klasifikasi) -----
function computeDashboardCounts(data) {
  var counts = {
    redSOC: 0, redAbnormal: 0, redHTR: 0,
    whiteSOC: 0, whiteAbnormal: 0, whiteHTR: 0
  };

  data.forEach(function (item) {
    var isRed = item.jenisTag === 'RED TAG';
    var klas = item.klasifikasi;
    if (isRed) {
      if (klas === 'SOC') counts.redSOC++;
      else if (klas === 'Abnormal') counts.redAbnormal++;
      else if (klas === 'HTR') counts.redHTR++;
    } else {
      if (klas === 'SOC') counts.whiteSOC++;
      else if (klas === 'Abnormal') counts.whiteAbnormal++;
      else if (klas === 'HTR') counts.whiteHTR++;
    }
  });

  return counts;
}

function renderDashboardCards(data) {
  var counts = computeDashboardCounts(data);

  // Ringkasan formulir — ikut filter Mesin/Bulan/Week/Tahun/pencarian yang aktif
  var totalMasuk = data.length;
  var totalDone = data.filter(function (item) { return item.status === 'Done'; }).length;
  var totalOpen = data.filter(function (item) { return item.status === 'Open'; }).length;
  document.getElementById('cardTotalMasuk').textContent = totalMasuk;
  document.getElementById('cardTotalDone').textContent = totalDone;
  document.getElementById('cardTotalOpen').textContent = totalOpen;

  document.getElementById('cardRedSOC').textContent = counts.redSOC;
  document.getElementById('cardRedAbnormal').textContent = counts.redAbnormal;
  document.getElementById('cardRedHTR').textContent = counts.redHTR;
  document.getElementById('cardWhiteSOC').textContent = counts.whiteSOC;
  document.getElementById('cardWhiteAbnormal').textContent = counts.whiteAbnormal;
  document.getElementById('cardWhiteHTR').textContent = counts.whiteHTR;
}

// ----- Daftar item hasil filter (read-only, tanpa tombol Edit) -----
function renderDashboardList(data) {
  var container = document.getElementById('dashListContainer');
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="icon">🗂️</div>Tidak ada data yang cocok dengan filter.</div>';
    return;
  }
  container.innerHTML = '';
  data.forEach(function (item) {
    container.appendChild(buildFormItemElement(item, { showEdit: false }));
  });
}

// ----- Grafik tren Red Tag vs White Tag, dapat difilter per week/bulan/tahun -----
function groupDashboardDataForChart(data, period) {
  var buckets = {};
  var orderedKeys = [];

  function ensureBucket(key) {
    if (!buckets[key]) {
      buckets[key] = { red: 0, white: 0 };
      orderedKeys.push(key);
    }
    return buckets[key];
  }

  data.forEach(function (item) {
    var key;
    if (period === 'week') {
      key = 'Week ' + item.week;
    } else if (period === 'tahun') {
      key = item.tahun ? String(item.tahun) : 'Tidak diketahui';
    } else {
      key = item.bulan || 'Tidak diketahui';
    }
    var bucket = ensureBucket(key);
    if (item.jenisTag === 'RED TAG') bucket.red++; else bucket.white++;
  });

  if (period === 'week') {
    orderedKeys = ['Week 1', 'Week 2', 'Week 3', 'Week 4'].filter(function (k) { return buckets[k]; });
  } else if (period === 'bulan') {
    orderedKeys = BULAN_LIST.filter(function (b) { return buckets[b]; });
  } else {
    orderedKeys.sort();
  }

  return {
    labels: orderedKeys,
    red: orderedKeys.map(function (k) { return buckets[k].red; }),
    white: orderedKeys.map(function (k) { return buckets[k].white; })
  };
}

function renderDashboardChart(data) {
  if (typeof Chart === 'undefined') {
    // Chart.js sedang/belum dimuat — coba render ulang begitu siap.
    ensureChartJs().then(function () { renderDashboardChart(data); }).catch(function () {});
    return;
  }

  var grouped = groupDashboardDataForChart(data, dashChartPeriod);
  var canvas = document.getElementById('dashChart');
  var ctx = canvas.getContext('2d');

  if (dashboardChart) {
    dashboardChart.data.labels = grouped.labels;
    dashboardChart.data.datasets[0].data = grouped.red;
    dashboardChart.data.datasets[1].data = grouped.white;
    dashboardChart.update();
    return;
  }

  dashboardChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: grouped.labels,
      datasets: [
        {
          label: 'Red Tag',
          data: grouped.red,
          backgroundColor: '#dc2626',
          borderRadius: 6,
          maxBarThickness: 34
        },
        {
          label: 'White Tag',
          data: grouped.white,
          backgroundColor: '#2563eb',
          borderRadius: 6,
          maxBarThickness: 34
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { font: { family: "'DM Sans', sans-serif", size: 12 }, boxWidth: 12, padding: 16 }
        },
        tooltip: { mode: 'index', intersect: false }
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { family: "'DM Sans', sans-serif" } } },
        y: { beginAtZero: true, ticks: { precision: 0, font: { family: "'DM Sans', sans-serif" } }, grid: { color: '#eef0f3' } }
      }
    }
  });
}
