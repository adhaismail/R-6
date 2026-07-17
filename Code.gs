/**
 * RTWT — Red Tag & White Tag Tracking System
 * Backend (Google Apps Script)
 */

// ====== CONFIG ======
var SPREADSHEET_ID = '1K_vRKFl9uDgmD-fl_dMqAU_gribn8XVVt9QWEGkUQ4k';
var DRIVE_FOLDER_ID = '1hc1Qjl4UJAy9Mqou5guqAFfhFQvzRnRL';
var SHEET_NAME = 'Data Formulir';

var HEADERS = [
  'Timestamp Submit', 'Tanggal', 'Bulan', 'Week', 'Mesin', 'Nama Operator',
  'Jenis Tag', 'Klasifikasi', 'Temuan', 'Korelasi Produktivitas', 'Korelasi HSE',
  'Korelasi 5R', 'Dokumentasi Sebelum', 'Dokumentasi Sesudah', 'Penanggulangan',
  'No. WR', 'Tanggal Perbaikan', 'Status'
];

// Column index map (1-based, matches HEADERS order)
// Catatan: kolom "ID" TIDAK lagi ada di spreadsheet (dihapus atas permintaan).
// ID formulir sekarang disimpan sebagai row-level Developer Metadata
// (tersembunyi, tidak tampil sebagai kolom) — lihat ROW_ID_METADATA_KEY,
// setRowId_() dan getRowIdMap_() di bawah. ID tetap dibutuhkan secara
// internal untuk menghubungkan setiap baris ke folder foto di Google Drive.
var COL = {
  TIMESTAMP: 1, TANGGAL: 2, BULAN: 3, WEEK: 4, MESIN: 5, OPERATOR: 6,
  JENIS_TAG: 7, KLASIFIKASI: 8, TEMUAN: 9, KOR_PRODUKTIVITAS: 10, KOR_HSE: 11,
  KOR_5R: 12, DOK_SEBELUM: 13, DOK_SESUDAH: 14, PENANGGULANGAN: 15, NO_WR: 16,
  TANGGAL_PERBAIKAN: 17, STATUS: 18
};

var REQUIRED_FIELDS = [
  'tanggal', 'bulan', 'week', 'mesin', 'namaOperator', 'jenisTag', 'klasifikasi',
  'temuan', 'korelasiProduktivitas', 'korelasiHSE', 'korelasi5R', 'status'
];

// ====== CACHE (mempercepat request berulang) ======
// Membaca seluruh sheet dengan getValues() adalah bagian paling lambat dari
// setiap request. Karena getOpenForms & getAllForms sering dipanggil
// berdekatan (mis. beberapa pengguna buka Dashboard/Riwayat hampir bersamaan),
// hasilnya di-cache singkat di CacheService. Cache otomatis dihapus saat ada
// data baru masuk/berubah (submitNewForm / updateOpenForm).
var CACHE_KEY_ALLFORMS = 'rtwt_all_forms_v1';
var CACHE_TTL_SEC = 20;

function getCachedAllForms_() {
  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get(CACHE_KEY_ALLFORMS);
    if (cached) return JSON.parse(cached);
  } catch (e) {
    // Kalau cache gagal dibaca, lanjut baca langsung dari sheet.
  }
  return null;
}

function setCachedAllForms_(list) {
  try {
    var cache = CacheService.getScriptCache();
    var json = JSON.stringify(list);
    // CacheService punya batas ~100KB per key — kalau data terlalu besar,
    // lewati saja caching (tetap aman, hanya tidak lebih cepat).
    if (json.length < 95000) cache.put(CACHE_KEY_ALLFORMS, json, CACHE_TTL_SEC);
  } catch (e) {
    // Diamkan — caching bersifat opsional, tidak boleh menggagalkan request.
  }
}

function clearFormsCache_() {
  try {
    CacheService.getScriptCache().remove(CACHE_KEY_ALLFORMS);
  } catch (e) {
    // no-op
  }
}

// ====== ID FORMULIR (row-level Developer Metadata, bukan kolom) ======
// Dulu ID formulir (mis. "RTWT-1721224511123") disimpan di kolom "ID" yang
// tampil di spreadsheet. Kolom itu sudah dihapus dari tampilan. ID tetap
// perlu disimpan di suatu tempat karena dipakai untuk mencari folder foto
// di Google Drive (lihat getFormPhotos). Sekarang ID disimpan sebagai
// "Developer Metadata" yang menempel pada baris — tidak tampil sebagai
// kolom, tapi tetap ikut baris itu meskipun baris lain ditambah/dihapus.
var ROW_ID_METADATA_KEY = 'rtwtId';

function setRowId_(sheet, rowIndex, id) {
  sheet.getRange(rowIndex, 1, 1, HEADERS.length)
    .addDeveloperMetadata(ROW_ID_METADATA_KEY, id, SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
}

// Mengambil peta { rowIndex(1-based) -> id } untuk semua baris sekaligus,
// supaya getAllForms() tidak perlu query metadata satu-satu per baris.
// Setiap entri diproses dalam try/catch TERPISAH — kalau satu entri
// metadata korup/bermasalah, hanya baris itu yang kehilangan ID-nya,
// baris lain tetap aman. (Sebelumnya satu error di tengah forEach bisa
// membuat SELURUH map kosong, sehingga tombol "Lihat Foto" selalu gagal
// dengan pesan "ID Formulir tidak ditemukan" untuk SEMUA baris.)
function getRowIdMap_(sheet) {
  var map = {};
  try {
    var found = sheet.createDeveloperMetadataFinder().withKey(ROW_ID_METADATA_KEY).find();
    found.forEach(function (md) {
      try {
        var range = md.getLocation().getRange();
        if (range) map[range.getRow()] = md.getValue();
      } catch (innerErr) {
        // Lewati entri ini saja, lanjut ke entri berikutnya.
      }
    });
  } catch (e) {
    // Kalau pencarian metadata gagal total, biarkan map kosong — baris
    // akan fallback ke sistem foto berbasis pencarian folder Drive.
  }
  return map;
}

// ====== FOTO (Developer Metadata berisi ID FILE foto langsung) ======
// Dulu tombol "Lihat Foto" harus melakukan request TERPISAH ke server
// (getFormPhotos) yang mencari folder Drive berdasarkan NAMA folder = ID
// formulir. Kalau ID formulir gagal terbaca (lihat getRowIdMap_ di atas)
// ATAU folder tidak ketemu persis by name, foto gagal tampil sama sekali
// — inilah penyebab pesan "ID Formulir tidak ditemukan".
//
// Sekarang: ID FILE setiap foto (hasil upload) disimpan sebagai Developer
// Metadata langsung pada baris yang sama saat submit, lalu getAllForms()
// mengembalikan URL foto tersebut LANGSUNG bersamaan dengan data formulir.
// Tombol foto jadi tidak perlu request tambahan yang bisa gagal, dan tidak
// bergantung pada nama folder sama sekali. Data lama (sebelum perubahan
// ini) otomatis fallback ke sistem lama (getFormPhotos by ID) supaya tetap
// berfungsi selama folder Drive-nya masih ada.
var ROW_PHOTOS_METADATA_KEY = 'rtwtPhotos';

function setRowPhotos_(sheet, rowIndex, photosObj) {
  try {
    sheet.getRange(rowIndex, 1, 1, HEADERS.length)
      .addDeveloperMetadata(ROW_PHOTOS_METADATA_KEY, JSON.stringify(photosObj), SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
  } catch (e) {
    // Diamkan — kalau gagal, baris ini akan fallback ke sistem lama
    // (folder-name lookup) selama folder & ID formulirnya masih ada.
  }
}

function getRowPhotosMap_(sheet) {
  var map = {};
  try {
    var found = sheet.createDeveloperMetadataFinder().withKey(ROW_PHOTOS_METADATA_KEY).find();
    found.forEach(function (md) {
      try {
        var range = md.getLocation().getRange();
        if (!range) return;
        map[range.getRow()] = JSON.parse(md.getValue());
      } catch (innerErr) {
        // Lewati entri ini saja.
      }
    });
  } catch (e) {
    // Biarkan map kosong — baris akan fallback ke sistem lama.
  }
  return map;
}

// Format daftar {id, name} file Drive menjadi objek siap-pakai untuk <img>.
function buildPhotoUrlList_(files) {
  if (!files || !files.length) return [];
  return files.map(function (f) {
    return {
      name: f.name || '',
      url: 'https://drive.google.com/thumbnail?id=' + f.id + '&sz=w1000',
      fullUrl: 'https://drive.google.com/thumbnail?id=' + f.id + '&sz=w2000'
    };
  });
}

// ====== MIGRASI SATU KALI: pindahkan kolom ID lama ke Developer Metadata ======
// PENTING — jalankan fungsi ini SATU KALI secara manual dari editor Apps
// Script (pilih fungsi ini di dropdown lalu klik Run) SEBELUM kolom "ID"
// dihapus dari sheet. Ini menyalin nilai ID yang sudah ada ke Developer
// Metadata supaya tombol "Lihat Foto" pada data LAMA tetap berfungsi.
// Setelah menjalankan ini dan melihat log "Migrasi selesai", baru jalankan
// deleteIdColumnFromSheet() (atau hapus kolom ID secara manual di Sheets).
function migrateIdColumnToRowMetadata() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) { Logger.log('Sheet "' + SHEET_NAME + '" tidak ditemukan.'); return; }

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2) { Logger.log('Tidak ada data untuk dimigrasikan.'); return; }

  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var idColIndex = headerRow.indexOf('ID') + 1; // 1-based; 0 kalau tidak ketemu
  if (idColIndex === 0) {
    Logger.log('Kolom "ID" tidak ditemukan di header. Mungkin sudah dimigrasi/dihapus sebelumnya — tidak ada yang perlu dilakukan.');
    return;
  }

  var idValues = sheet.getRange(2, idColIndex, lastRow - 1, 1).getValues();
  var migrated = 0, skipped = 0;
  for (var i = 0; i < idValues.length; i++) {
    var id = idValues[i][0];
    var rowIndex = i + 2;
    if (!id) { skipped++; continue; }
    sheet.getRange(rowIndex, 1, 1, lastCol)
      .addDeveloperMetadata(ROW_ID_METADATA_KEY, String(id), SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
    migrated++;
  }
  Logger.log('Migrasi selesai. Berhasil: ' + migrated + ' baris, dilewati (ID kosong): ' + skipped +
    '. Sekarang aman menjalankan deleteIdColumnFromSheet() untuk menghapus kolom ID.');
}

// Menghapus kolom "ID" dari sheet. Jalankan HANYA SETELAH
// migrateIdColumnToRowMetadata() berhasil (lihat log-nya).
function deleteIdColumnFromSheet() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) { Logger.log('Sheet "' + SHEET_NAME + '" tidak ditemukan.'); return; }

  var lastCol = sheet.getLastColumn();
  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var idColIndex = headerRow.indexOf('ID') + 1;
  if (idColIndex === 0) {
    Logger.log('Kolom "ID" tidak ditemukan — kemungkinan sudah dihapus sebelumnya.');
    return;
  }
  sheet.deleteColumn(idColIndex);
  clearFormsCache_();
  Logger.log('Kolom ID (kolom ke-' + idColIndex + ') berhasil dihapus.');
}

// ====== WEB APP ENTRY (JSON API — dipanggil dari frontend GitHub Pages via fetch) ======
function doGet(e) {
  var action = e && e.parameter ? e.parameter.action : null;
  var result;
  try {
    if (action === 'getOpenForms') {
      result = getOpenForms();
    } else if (action === 'getAllForms') {
      result = getAllForms();
    } else if (action === 'getFormPhotos') {
      result = getFormPhotos(e.parameter.id);
    } else {
      result = { success: false, message: 'Unknown action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: err.message };
  }
  return jsonOutput_(result);
}

function doPost(e) {
  var result;
  try {
    var body = JSON.parse(e.postData.contents);
    var action = body.action;
    if (action === 'submitNewForm') {
      result = submitNewForm(body.payload);
    } else if (action === 'updateOpenForm') {
      result = updateOpenForm(body.rowIndex, body.payload);
    } else {
      result = { success: false, message: 'Unknown action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: err.message };
  }
  return jsonOutput_(result);
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ====== SHEET HELPERS ======
function getSheet_() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#eef2ff');
    sheet.setFrozenRows(1);
    for (var i = 1; i <= HEADERS.length; i++) sheet.autoResizeColumn(i);
  }
  return sheet;
}

function fmtDisplay_(value) {
  if (!value) return '';
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd MMM yyyy, HH:mm');
}

// Mengambil tahun dari nilai Tanggal (dipakai untuk filter "Per Tahun" di Dashboard)
function getTahun_(value) {
  if (!value) return '';
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear();
}

function fmtInput_(value) {
  if (!value) return '';
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm");
}

// ====== VALIDATION ======
function validateRequired_(data) {
  var missing = [];
  REQUIRED_FIELDS.forEach(function (key) {
    var val = data[key];
    if (val === undefined || val === null || String(val).trim() === '') {
      missing.push(key);
    }
  });
  if (missing.length > 0) {
    throw new Error('Field wajib belum diisi: ' + missing.join(', '));
  }
}

// ====== DRIVE HELPERS ======
function getSubmissionFolder_(id) {
  var mainFolder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  return mainFolder.createFolder(id);
}

function uploadPhotos_(files, parentFolder, subfolderName) {
  var subfolder = parentFolder.createFolder(subfolderName);
  var uploaded = [];
  files.forEach(function (f, idx) {
    var bytes = Utilities.base64Decode(f.data);
    var name = f.name || (subfolderName + '_' + (idx + 1));
    var blob = Utilities.newBlob(bytes, f.mimeType || 'image/jpeg', name);
    var file = subfolder.createFile(blob);
    try {
      // File individual juga perlu izin publik (view) supaya bisa dimuat
      // sebagai <img src="..."> langsung. Sharing di level folder (di bawah)
      // umumnya sudah mencakup file di dalamnya, tapi diset eksplisit juga
      // di sini untuk berjaga-jaga (mis. kebijakan Workspace tertentu).
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (fileShareErr) {
      // Diamkan — tidak menghentikan proses submit.
    }
    uploaded.push({ id: file.getId(), name: name });
  });
  try {
    // Sebagian akun (Google Workspace dengan kebijakan sharing dibatasi admin)
    // menolak permintaan "Anyone with link". Kalau gagal, jangan gagalkan
    // seluruh submit — folder & file tetap tersimpan, hanya saja mungkin
    // hanya bisa diakses oleh sesama pengguna dalam satu organisasi/domain.
    subfolder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (sharingErr) {
    // Diamkan — tidak menghentikan proses submit.
  }
  return { url: subfolder.getUrl(), files: uploaded };
}

// ====== PUBLIC API: SUBMIT NEW FORM ======
function submitNewForm(data) {
  try {
    validateRequired_(data);

    var sheet = getSheet_();
    var id = 'RTWT-' + new Date().getTime();

    // Dokumentasi sekarang opsional — folder & upload hanya dibuat kalau
    // memang ada foto yang dikirim, supaya tidak menyisakan folder Drive
    // kosong untuk laporan tanpa foto.
    var hasSebelum = data.fotoSebelum && data.fotoSebelum.length > 0;
    var hasSesudah = data.fotoSesudah && data.fotoSesudah.length > 0;
    var sebelumUrl = '', sesudahUrl = '';
    var sebelumFiles = [], sesudahFiles = [];
    var submissionFolder = null;

    if (hasSebelum || hasSesudah) {
      submissionFolder = getSubmissionFolder_(id);
      if (hasSebelum) {
        var uploadedSebelum = uploadPhotos_(data.fotoSebelum, submissionFolder, 'Dokumentasi Sebelum');
        sebelumUrl = uploadedSebelum.url;
        sebelumFiles = uploadedSebelum.files;
      }
      if (hasSesudah) {
        var uploadedSesudah = uploadPhotos_(data.fotoSesudah, submissionFolder, 'Dokumentasi Sesudah');
        sesudahUrl = uploadedSesudah.url;
        sesudahFiles = uploadedSesudah.files;
      }
    }

    var rowIndex = sheet.getLastRow() + 1;
    var row = [];
    row[COL.TIMESTAMP - 1] = new Date();
    row[COL.TANGGAL - 1] = new Date(data.tanggal);
    row[COL.BULAN - 1] = data.bulan;
    row[COL.WEEK - 1] = data.week;
    row[COL.MESIN - 1] = data.mesin;
    row[COL.OPERATOR - 1] = data.namaOperator;
    row[COL.JENIS_TAG - 1] = data.jenisTag;
    row[COL.KLASIFIKASI - 1] = data.klasifikasi;
    row[COL.TEMUAN - 1] = data.temuan;
    row[COL.KOR_PRODUKTIVITAS - 1] = data.korelasiProduktivitas;
    row[COL.KOR_HSE - 1] = data.korelasiHSE;
    row[COL.KOR_5R - 1] = data.korelasi5R;
    row[COL.DOK_SEBELUM - 1] = '';
    row[COL.DOK_SESUDAH - 1] = '';
    row[COL.PENANGGULANGAN - 1] = data.penanggulangan || '';
    row[COL.NO_WR - 1] = data.noWR || '';
    row[COL.TANGGAL_PERBAIKAN - 1] = data.tanggalPerbaikan ? new Date(data.tanggalPerbaikan) : '';
    row[COL.STATUS - 1] = data.status;

    sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);
    if (sebelumUrl) sheet.getRange(rowIndex, COL.DOK_SEBELUM).setFormula('=HYPERLINK("' + sebelumUrl + '","LINK")');
    if (sesudahUrl) sheet.getRange(rowIndex, COL.DOK_SESUDAH).setFormula('=HYPERLINK("' + sesudahUrl + '","LINK")');
    setRowId_(sheet, rowIndex, id);
    if (sebelumFiles.length > 0 || sesudahFiles.length > 0) {
      setRowPhotos_(sheet, rowIndex, { sebelum: sebelumFiles, sesudah: sesudahFiles });
    }

    clearFormsCache_();
    return { success: true, id: id };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ====== PUBLIC API: GET OPEN FORMS ======
// Diturunkan dari getAllForms() (yang sudah di-cache) alih-alih melakukan
// pembacaan penuh sheet-nya sendiri — jadi tidak ada lagi 2x baca sheet
// yang sama saat Dashboard/Riwayat dan Formulir Open dibuka berdekatan.
function getOpenForms() {
  return getAllForms().filter(function (item) { return item.status === 'Open'; });
}

// ====== PUBLIC API: GET ALL FORMS (RIWAYAT — DONE & OPEN) ======
function getAllForms() {
  var cached = getCachedAllForms_();
  if (cached) return cached;

  var sheet = getSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var data = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var idMap = getRowIdMap_(sheet);
  var photosMap = getRowPhotosMap_(sheet);
  var result = [];

  data.forEach(function (r, i) {
    var status = String(r[COL.STATUS - 1]).trim();
    if (!status) return;
    var rowIndex = i + 2;
    var rowPhotos = photosMap[rowIndex] || null;
    result.push({
      rowIndex: rowIndex,
      id: idMap[rowIndex] || '',
      // Foto disertakan LANGSUNG di sini (kalau tersedia) supaya tombol
      // "Foto Sebelum/Sesudah" di frontend tidak perlu request terpisah
      // yang bisa gagal. null berarti data lama — frontend akan fallback
      // ke getFormPhotos(id) seperti sebelumnya.
      fotoSebelum: rowPhotos ? buildPhotoUrlList_(rowPhotos.sebelum) : null,
      fotoSesudah: rowPhotos ? buildPhotoUrlList_(rowPhotos.sesudah) : null,
      tanggal: fmtDisplay_(r[COL.TANGGAL - 1]),
      bulan: r[COL.BULAN - 1],
      week: r[COL.WEEK - 1],
      tahun: getTahun_(r[COL.TANGGAL - 1]),
      mesin: r[COL.MESIN - 1],
      namaOperator: r[COL.OPERATOR - 1],
      jenisTag: r[COL.JENIS_TAG - 1],
      klasifikasi: r[COL.KLASIFIKASI - 1],
      temuan: r[COL.TEMUAN - 1],
      korelasiProduktivitas: r[COL.KOR_PRODUKTIVITAS - 1],
      korelasiHSE: r[COL.KOR_HSE - 1],
      korelasi5R: r[COL.KOR_5R - 1],
      penanggulangan: r[COL.PENANGGULANGAN - 1],
      noWR: r[COL.NO_WR - 1],
      tanggalPerbaikanDisplay: fmtDisplay_(r[COL.TANGGAL_PERBAIKAN - 1]),
      tanggalPerbaikanInput: fmtInput_(r[COL.TANGGAL_PERBAIKAN - 1]),
      status: status
    });
  });

  // Newest first
  result.sort(function (a, b) { return b.rowIndex - a.rowIndex; });
  setCachedAllForms_(result);
  return result;
}

// ====== PUBLIC API: GET FORM PHOTOS (untuk tombol "Lihat Foto") ======
function getFormPhotos(id) {
  try {
    if (!id) throw new Error('ID formulir tidak ditemukan.');
    var mainFolder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    var subIter = mainFolder.getFoldersByName(id);
    if (!subIter.hasNext()) {
      return { success: false, message: 'Folder dokumentasi tidak ditemukan.' };
    }
    var submissionFolder = subIter.next();
    return {
      success: true,
      sebelum: listPhotoUrls_(submissionFolder, 'Dokumentasi Sebelum'),
      sesudah: listPhotoUrls_(submissionFolder, 'Dokumentasi Sesudah')
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function listPhotoUrls_(parentFolder, subfolderName) {
  var iter = parentFolder.getFoldersByName(subfolderName);
  if (!iter.hasNext()) return [];
  var subfolder = iter.next();
  var files = subfolder.getFiles();
  var urls = [];
  while (files.hasNext()) {
    var f = files.next();
    urls.push({
      name: f.getName(),
      // URL thumbnail Google Drive — jauh lebih stabil untuk dipakai langsung
      // sebagai <img src=""> dibanding "uc?export=view" yang sering gagal
      // dimuat (icon rusak) karena diblokir sebagai hotlink oleh Drive.
      url: 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w1000',
      // URL resolusi penuh, dipakai saat foto diperbesar (lightbox)
      fullUrl: 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w2000'
    });
  }
  return urls;
}

// ====== PUBLIC API: UPDATE OPEN FORM ======
function updateOpenForm(rowIndex, updateObj) {
  try {
    if (!rowIndex || !updateObj) throw new Error('Data tidak lengkap.');
    if (!updateObj.penanggulangan || !updateObj.noWR || !updateObj.tanggalPerbaikan || !updateObj.status) {
      throw new Error('Semua field (Penanggulangan, No. WR, Tanggal Perbaikan, Status) wajib diisi.');
    }
    var sheet = getSheet_();
    sheet.getRange(rowIndex, COL.PENANGGULANGAN).setValue(updateObj.penanggulangan);
    sheet.getRange(rowIndex, COL.NO_WR).setValue(updateObj.noWR);
    sheet.getRange(rowIndex, COL.TANGGAL_PERBAIKAN).setValue(new Date(updateObj.tanggalPerbaikan));
    sheet.getRange(rowIndex, COL.STATUS).setValue(updateObj.status);
    clearFormsCache_();
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}
