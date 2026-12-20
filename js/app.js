/* app.js — SIPerbandingan ARKAS v2.0
   Arsitektur: gas-pro-api (Pure REST POST text/plain), gas-scale-turbo (SWR + dedup + epoch + 0ms DOM patch),
   SIPLah Product Card Builder (Gambar 2), & Dropdown per Kegiatan ARKAS (Gambar 3). */
'use strict';

if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

// =========================================================
// KONFIGURASI, SWR CACHE & REST API DEDUPLIKASI
// =========================================================
const LS_PREFIX = 'siperb_v2_';
const _inflight = {};
let _writeEpoch = 0;
let _authToken = sessionStorage.getItem(LS_PREFIX + 'token') || '';
let _templates = [];
let _searchTimer = null;

function getGasUrl() {
    const override = localStorage.getItem(LS_PREFIX + 'gas_url') || '';
    const cfg = (window.APP_CONFIG && window.APP_CONFIG.GAS_URL) || '';
    return (override || cfg).trim();
}

function cacheGet(key, maxAgeMs = 300000) {
    try {
        const raw = localStorage.getItem(LS_PREFIX + key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (Date.now() - parsed.ts > maxAgeMs) return null;
        return parsed.val;
    } catch (_) { return null; }
}

function cacheSet(key, val) {
    try {
        localStorage.setItem(LS_PREFIX + key, JSON.stringify({ ts: Date.now(), val }));
    } catch (_) {}
}

async function api(action, data = {}, opts = {}) {
    const gasUrl = getGasUrl();
    if (!gasUrl) return { success: false, message: 'GAS_URL belum diisi (mode lokal).' };

    const isRead = /^(get|list|ping|de\.list)/i.test(action);
    if (!isRead) _writeEpoch++;

    const key = _writeEpoch + '|' + action + '|' + JSON.stringify(data || {});
    if (isRead && _inflight[key] && !opts.noDedup) return _inflight[key];

    const run = (async () => {
        try {
            const res = await fetch(gasUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // WAJIB anti-CORS GAS
                body: JSON.stringify({ action, data, token: _authToken || undefined })
            });
            return await res.json();
        } catch (err) {
            return { success: false, message: err.message || 'Gagal terhubung ke server GAS.' };
        }
    })();

    if (isRead) {
        _inflight[key] = run;
        run.finally(() => delete _inflight[key]);
    }
    return run;
}

// =========================================================
// STATE APLIKASI
// =========================================================
let currentStep = 1;
let rkasItems = [];
let expandedActivities = {};
let activeActivityFilter = '__ALL__';
let activePasteTarget = null; // { itemId, storeNum }

// State Cropper (Default preset: Kartu SIPLah 3:4 persis Gambar 2)
let cropState = {
    itemId: null,
    storeNum: null,
    imageObj: null,
    dataUrl: null,
    preset: 'card',
    isDrawing: false,
    startX: 0,
    startY: 0,
    rect: null
};

// State Kartu Produk SIPLah Builder (Gambar 2)
let cbState = {
    itemId: null,
    storeNum: null,
    photoImg: null,
    manualDpp: false
};

// Data contoh persis dari ARKAS Gambar 3 + perlengkapan sekolah
const SAMPLE_RKAS_DATA = [
    { id: 37, rekCode: '5.1.02.01.01.0026', actCode: '03.03.16', activity: 'Penyusunan Pembagian Tugas Guru dan Jadwal Pelajaran', name: 'Fotocopy - Folio', volume: 250, unit: 'lembar', price: 500, spec: 'Fotocopy dokumen ukuran F4', selected: false, price1: 500, price2: 550, url1: '', url2: '', img1: null, img2: null },
    { id: 39, rekCode: '5.1.02.01.01.0024', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Ballpoint - Ballpoint 0,5mm', volume: 6, unit: 'buah', price: 6000, spec: 'Ballpoint tinta hitam 0,5mm', selected: false, price1: 5500, price2: 6000, url1: '', url2: '', img1: null, img2: null },
    { id: 40, rekCode: '5.1.02.01.01.0024', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Pensil-Gambar', volume: 6, unit: 'buah', price: 6500, spec: 'Pensil gambar standar', selected: false, price1: 6000, price2: 6500, url1: '', url2: '', img1: null, img2: null },
    { id: 41, rekCode: '5.1.02.01.01.0024', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'BUKU GAMBAR', volume: 6, unit: 'buah', price: 7000, spec: 'Buku gambar ukuran A4', selected: false, price1: 6500, price2: 7500, url1: '', url2: '', img1: null, img2: null },
    { id: 42, rekCode: '5.1.02.01.01.0024', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Setip - Setip Biasa', volume: 6, unit: 'buah', price: 4000, spec: 'Penghapus pensil standar', selected: false, price1: 3800, price2: 4200, url1: '', url2: '', img1: null, img2: null },
    { id: 43, rekCode: '5.1.02.01.01.0024', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Crayon', volume: 2, unit: 'buah', price: 22000, spec: 'Crayon warna isi 12', selected: false, price1: 21000, price2: 23000, url1: '', url2: '', img1: null, img2: null },
    { id: 44, rekCode: '5.1.02.01.01.0024', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Spidol Kecil 12 Warna', volume: 2, unit: 'buah', price: 21500, spec: 'Spidol warna isi 12', selected: false, price1: 20500, price2: 22000, url1: '', url2: '', img1: null, img2: null },
    { id: 45, rekCode: '5.1.02.01.01.0025', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Kertas Karton - Kertas Manila', volume: 10, unit: 'lembar', price: 4000, spec: 'Kertas manila ukuran standar', selected: false, price1: 3900, price2: 4100, url1: '', url2: '', img1: null, img2: null },
    { id: 46, rekCode: '5.1.02.01.01.0025', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Kertas Karton - Kertas Folio bergaris', volume: 1, unit: 'pack', price: 58500, spec: 'Kertas folio bergaris 1 pack', selected: false, price1: 56000, price2: 59000, url1: '', url2: '', img1: null, img2: null },
    { id: 47, rekCode: '5.1.02.01.01.0026', actCode: '03.03.19', activity: 'Pelaksanaan Lomba Lomba', name: 'Cetak MMT', volume: 4, unit: 'm2', price: 74300, spec: 'Cetak banner MMT lomba', selected: false, price1: 72000, price2: 75000, url1: '', url2: '', img1: null, img2: null },
    { id: 52, rekCode: '5.1.02.01.01.0026', actCode: '03.03.21', activity: 'Perayaan Hari Besar Agama, Nasional, dan Daerah', name: 'Cetak MMT', volume: 20, unit: 'm2', price: 74300, spec: 'Cetak banner MMT kegiatan hari besar', selected: false, price1: 72000, price2: 75000, url1: '', url2: '', img1: null, img2: null },
    { id: 100, rekCode: '5.1.02.01.01.0024', actCode: '05.08.04', activity: 'Pembelian Bahan Habis Pakai Pembelajaran & Administrasi', name: 'Buku Tulis Biasa', volume: 20, unit: 'buah', price: 4100, spec: 'Buku tulis isi 38 lembar standar', selected: true, price1: 4100, price2: 4300, url1: '', url2: '', img1: null, img2: null },
    { id: 101, rekCode: '5.1.02.01.01.0024', actCode: '05.08.04', activity: 'Pembelian Bahan Habis Pakai Pembelajaran & Administrasi', name: 'Kertas HVS 70gr - Folio (500 lb)', volume: 6, unit: 'rim', price: 65000, spec: 'Kertas HVS F4 70 gsm', selected: true, price1: 63500, price2: 66000, url1: '', url2: '', img1: null, img2: null }
];

// =========================================================
// UTILITIES
// =========================================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const colors = { success: 'bg-emerald-600 text-white', warning: 'bg-amber-500 text-white', error: 'bg-rose-600 text-white', info: 'bg-slate-800 text-white' };
    const icons = { success: 'fa-circle-check', warning: 'fa-triangle-exclamation', error: 'fa-circle-xmark', info: 'fa-circle-info' };
    const toast = document.createElement('div');
    toast.className = `pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl shadow-lg text-xs sm:text-sm font-medium transition-all duration-200 ${colors[type] || colors.info}`;
    toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} mt-0.5 shrink-0"></i><span class="leading-snug">${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-x-4');
        setTimeout(() => toast.remove(), 220);
    }, 3800);
}

function formatRupiah(num, dot = true) {
    const n = Math.round(Number(num) || 0);
    const s = n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (dot ? 'Rp. ' : 'Rp ') + s;
}

function hitungDppNilaiLain(harga) {
    const h = Number(harga) || 0;
    if (h <= 0) return 0;
    // Rumus SIPLah PMK 131/2024: Rp 4.100 -> Rp 3.385
    return Math.floor((h / 1.11) * (11 / 12));
}

function formatIndonesianDate(isoDate) {
    if (!isoDate) return '';
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const p = isoDate.split('-');
    return p.length === 3 ? `${parseInt(p[2], 10)} ${months[parseInt(p[1], 10) - 1] || ''} ${p[0]}` : isoDate;
}

function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function guessSpec(name) {
    const l = (name || '').toLowerCase();
    // Format ringkas 1 kalimat sesuai contoh standar spesifikasi (Gambar 3)
    if (l.includes('tinta') && (l.includes('refill') || l.includes('cmyk') || l.includes('printer'))) return 'Isi empat warna, berbasis air.';
    if (l.includes('tinta')) return 'Tinta cetak tajam, cepat kering.';
    if (l.includes('buffalo')) return 'Tekstur serat jeruk, bahan tebal.';
    if (l.includes('hvs') && (l.includes('folio') || l.includes('f4'))) return 'Ukuran F4, berat 70 gsm.';
    if (l.includes('hvs') && l.includes('a4')) return 'Ukuran A4, berat 70 gsm.';
    if (l.includes('hvs')) return 'Kertas putih halus, berat 70 gsm.';
    if (l.includes('manila')) return 'Lembaran tebal, ukuran standar karton.';
    if (l.includes('folio') && l.includes('bergaris')) return 'Ukuran F4, garis rapi jelas.';
    if (l.includes('karton')) return 'Bahan tebal, tidak mudah sobek.';
    if (l.includes('baterai') && (l.includes('aaa') || l.includes('kecil'))) return 'Tegangan 1.5 volt, ukuran AAA.';
    if (l.includes('baterai')) return 'Tegangan 1.5 volt, daya tahan lama.';
    if (l.includes('clipboard') || l.includes('papan jalan')) return 'Ukuran F4, penjepit besi kuat.';
    if (l.includes('stabilo') || l.includes('stabillo') || l.includes('highlighter')) return 'Ujung tebal, warna neon terang.';
    if (l.includes('buku') && l.includes('batik')) return 'Sampul motif batik, isi seratus.';
    if (l.includes('buku tulis') && l.includes('58')) return 'Isi lima puluh delapan lembar.';
    if (l.includes('buku tulis')) return 'Isi tiga puluh delapan lembar.';
    if (l.includes('buku gambar') && l.includes('a3')) return 'Ukuran A3, kertas putih tebal.';
    if (l.includes('buku gambar')) return 'Ukuran A4, kertas putih tebal.';
    if (l.includes('gunting') && l.includes('sedang')) return 'Ukuran sedang, mata pisau tajam.';
    if (l.includes('gunting') && l.includes('besar')) return 'Ukuran besar, mata pisau tajam.';
    if (l.includes('gunting')) return 'Mata pisau baja, pegangan nyaman.';
    if (l.includes('pembolong') || l.includes('pelubang') || l.includes('perforator')) return 'Bahan logam kokoh, dua lubang.';
    if (l.includes('amplop') && (l.includes('tanggung') || l.includes('sedang'))) return 'Ukuran sedang, berperekat tutup praktis.';
    if (l.includes('amplop')) return 'Kertas putih rapi, berperekat praktis.';
    if (l.includes('isi') && l.includes('cutter') && l.includes('kecil')) return 'Bilah baja tajam, ukuran kecil.';
    if (l.includes('isi') && l.includes('cutter') && (l.includes('besar') || l.includes('l-500') || l.includes('l500'))) return 'Bilah baja tajam, ukuran besar.';
    if (l.includes('cutter')) return 'Bilah pisau tajam, bodi ramping.';
    if (l.includes('ballpoint') || l.includes('pulpen') || l.includes('bolpoin')) return 'Tinta hitam lancar, ujung 0.5mm.';
    if (l.includes('pensil') && l.includes('warna')) return 'Warna cerah, inti tidak mudah patah.';
    if (l.includes('pensil')) return 'Grafit halus, tidak mudah patah.';
    if (l.includes('setip') || l.includes('penghapus')) return 'Bahan karet lembut, bersih menghapus.';
    if (l.includes('crayon') || l.includes('krayon')) return 'Warna cerah, aman untuk anak.';
    if (l.includes('spidol') && (l.includes('warna') || l.includes('kecil'))) return 'Warna cerah, tinta tidak mudah pudar.';
    if (l.includes('spidol')) return 'Ujung presisi, tinta cepat kering.';
    if (l.includes('fotocopy') || l.includes('fotokopi')) return 'Cetak hitam putih, ukuran F4.';
    if (l.includes('mmt') || l.includes('banner') || l.includes('spanduk')) return 'Bahan vinyl MMT, cetak tajam.';
    if (l.includes('lakban') || l.includes('isolasi')) return 'Daya rekat kuat, mudah dipotong.';
    if (l.includes('lem')) return 'Daya rekat kuat, cepat kering.';
    if (l.includes('stapler') || l.includes('hekter')) return 'Bodi kokoh, menjepit kertas kuat.';
    if (l.includes('staples') || l.includes('isi stapler')) return 'Bahan baja rapi, tidak mudah bengkok.';
    if (l.includes('map')) return 'Ukuran F4, bahan rapi dan kuat.';
    if (l.includes('raket')) return 'Rangka ringan, senar kuat terpasang.';
    if (l.includes('stopwatch')) return 'Layar digital jelas, pengukur akurat.';
    if (l.includes('bola basket')) return 'Bahan karet bertekstur, pantulan stabil.';
    if (l.includes('bola voli')) return 'Bahan lembut, jahitan kuat rapi.';
    if (l.includes('bola kaki') || l.includes('bola sepak')) return 'Jahitan kuat, tekanan udara stabil.';
    if (l.includes('shuttle') || l.includes('shutle') || l.includes('kock') || l.includes('kok')) return 'Bulu rapi, terbang stabil seimbang.';
    if (l.includes('cat')) return 'Daya tutup baik, cepat kering.';
    if (l.includes('kuas')) return 'Bulu halus rapat, gagang kayu.';
    if (l.includes('printer')) return 'Fungsi cetak, pindai, dan salin.';
    return `Kualitas baik, sesuai kebutuhan sekolah.`;
}

// Deteksi rasio gambar melebar (landscape > 1.35 seperti screenshot layar penuh Gambar 1)
function checkImageAspect(dataUrl) {
    return new Promise(resolve => {
        if (!dataUrl) return resolve({ wide: false, w: 0, h: 0 });
        const img = new Image();
        img.onload = () => resolve({ wide: img.naturalWidth > img.naturalHeight * 1.32, w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ wide: false, w: 0, h: 0 });
        img.src = dataUrl;
    });
}

// =========================================================
// NAVIGASI INSTAN (TANPA DELAY / SCROLL LAMBAT)
// =========================================================
function goToStep(step) {
    if (step >= 2 && rkasItems.length === 0) {
        showToast('Unggah PDF RKAS atau klik Muat Data Contoh terlebih dahulu.', 'warning');
        step = 1;
    }
    if (step >= 3 && !rkasItems.some(i => i.selected)) {
        showToast('Centang minimal 1 item belanja terlebih dahulu.', 'warning');
        step = 2;
    }

    currentStep = step;
    for (let s = 1; s <= 4; s++) {
        const sec = document.getElementById(`stepSection${s}`);
        const tab = document.getElementById(`stepTab${s}`);
        if (sec) sec.classList.toggle('hidden', s !== step);
        if (tab) {
            const badge = tab.querySelector('span');
            if (s === step) {
                tab.className = 'step-tab flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border border-indigo-600 bg-indigo-50 text-indigo-700 transition whitespace-nowrap';
                if (badge) badge.className = 'w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold bg-indigo-600 text-white';
            } else if (s < step) {
                tab.className = 'step-tab flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700 transition whitespace-nowrap';
                if (badge) badge.className = 'w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold bg-emerald-600 text-white';
            } else {
                tab.className = 'step-tab flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 transition whitespace-nowrap';
                if (badge) badge.className = 'w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold bg-slate-200 text-slate-600';
            }
        }
    }

    if (step === 2) { populateActivityDropdown(); renderRkasByActivity(); }
    if (step === 3) renderComparisonMatrix();
    if (step === 4) renderDocuments();
    window.scrollTo(0, 0);
}

function proceedToStep3() {
    if (!rkasItems.some(i => i.selected)) return showToast('Centang minimal 1 item belanja.', 'warning');
    goToStep(3);
}

function proceedToStep4() {
    if (!rkasItems.some(i => i.selected)) return showToast('Tidak ada item belanja dipilih.', 'warning');
    goToStep(4);
}

// =========================================================
// STEP 1: PARSING PDF RKAS (FORMAT ARKAS GAMBAR 3)
// =========================================================
function cleanActivityName(rawText) {
    return (rawText || '')
        .replace(/\b[1-9]\s*\.\s*\d\s*(?:\.\s*\d{2}\s*){3}(?:\s*[\.\s]\s*\d{3,4})?(?=\s|$|[^0-9A-Za-z])/g, ' ')
        .replace(/^\d+\.\s*/, '')
        .replace(/\b\d{2}\s*\.\s*\d{2}\s*\.\s*\d{2}(?:\s*\.\s*\d{2})?\.?(?=\s|$|[^0-9A-Za-z])/g, ' ')
        .replace(/\b\d{2}\s*\.\s*\d{2}\.?(?=\s|$|[^0-9A-Za-z])/g, ' ')
        .replace(/\b00\d{2}\b/g, ' ')
        .replace(/\bRp\.?\s*[\d\.,]+.*$/i, '')
        .replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d{2})?\b.*$/g, '')
        .replace(/\b0\s*$/g, '')
        .replace(/\s+/g, ' ')
        .replace(/^[-\s\.,:]+|[-\s\.,:]+$/g, '')
        .trim();
}

function cleanItemDescription(rawText) {
    return (rawText || '')
        .replace(/\b[1-9]\s*\.\s*\d\s*(?:\.\s*\d{2}\s*){3}(?:\s*[\.\s]\s*\d{3,4})?(?=\s|$|[^0-9A-Za-z])/g, ' ')
        .replace(/\b5\.\d\.\d{2}(?:\.\d{2}){1,2}\.?(?=\s|$|[^0-9A-Za-z])/g, ' ')
        .replace(/(?:^|\s)\.\d{3,4}\b/g, ' ')
        .replace(/\b00\d{2}\b/g, ' ')
        .replace(/\b\d{2}\s*\.\s*\d{2}\s*\.\s*\d{2}(?:\s*\.\s*\d{2})?\.?(?=\s|$|[^0-9A-Za-z])/g, ' ')
        .replace(/\b\d{2}\s*\.\s*\d{2}\.(?!\d)/g, ' ')
        .replace(/^\d+\.\s*/, '')
        .replace(/--+/g, '')
        .replace(/\s+/g, ' ')
        .replace(/^[-\s\.,:]+|[-\s\.,:]+$/g, '')
        .trim();
}

function extractProgramCode(text) {
    // Hapus kode rekening 5-6 segmen (termasuk bila ada spasi di sekitar titik / sub-kode 0026)
    const withoutRek = String(text || '')
        .replace(/[1-9]\s*\.\s*\d\s*(?:\.\s*\d{2}\s*){3}(?:\s*[\.\s]\s*\d{3,4})?/g, ' ')
        .replace(/5\s*\.\s*\d\s*\.\s*\d{2}(?:\s*\.\s*\d{2}){1,2}\.?/g, ' ');
    // Tangkap kode program/kegiatan ARKAS: 03.03.16. atau 03. 03. 16. atau 4 segmen 03.03.16.01
    const m4 = withoutRek.match(/(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{2})\.?(?=\s|$|[^0-9])/);
    if (m4) return `${m4[1]}.${m4[2]}.${m4[3]}.${m4[4]}`;
    const m3 = withoutRek.match(/(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{2})\.?(?=\s|$|[^0-9])/);
    if (m3) return `${m3[1]}.${m3[2]}.${m3[3]}`;
    return null;
}

function isGenericSiteLogo(url) {
    const u = String(url || '').toLowerCase();
    if (!u) return true;
    return /(logo|tokoladang|favicon|apple-touch|sprite|placeholder|default[-_]|og[-_]image|meta[-_]image|brand[-_]|header[-_]img|social[-_]share|siplah.*icon|\.svg(\?|$))/i.test(u);
}

function normalizeActivityKey(act) {
    return (cleanActivityName(act) || 'Kegiatan RKAS Lainnya').replace(/\s+/g, ' ').trim();
}

function getGroupKey(item) {
    const code = (item.actCode || '').replace(/\.$/, '').trim();
    const name = normalizeActivityKey(item.activity);
    return code ? `${code}. ${name}` : name;
}

function loadSampleRkas() {
    rkasItems = JSON.parse(JSON.stringify(SAMPLE_RKAS_DATA));
    expandedActivities = {};
    // Buka otomatis 03.03.19 agar langsung terlihat contoh Gambar 3
    expandedActivities['03.03.19. Pelaksanaan Lomba Lomba'] = true;
    activeActivityFilter = '__ALL__';
    showToast('Data contoh ARKAS berhasil dimuat (format kode kegiatan Gambar 3).', 'success');
    goToStep(2);
}

async function handlePdfUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (!window.pdfjsLib) return showToast('Pustaka PDF.js gagal dimuat.', 'error');

    const loadingEl = document.getElementById('pdfLoadingState');
    loadingEl.classList.remove('hidden');

    try {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let fullText = '';
        const allRawLines = [];
        const allRecords = [];
        let colBounds = { noMaxX: 55, progMinX: 0, progMaxX: 0, uraianMinX: 0, uraianMaxX: 430, volX: 0, unitX: 0, tarifX: 0, jumlahX: 0, detected: false };
        let currentRecord = null;

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
            const page = await pdf.getPage(pageNum);
            const vp = page.getViewport({ scale: 1 });
            if (!colBounds.detected && vp.width > 700) colBounds.uraianMaxX = vp.width * 0.50;

            const tc = await page.getTextContent();
            const rowsMap = new Map();
            tc.items.forEach(item => {
                const str = (item.str || '').trim();
                if (!str) return;
                const x = item.transform[4];
                const y = Math.round(item.transform[5] / 3) * 3;
                if (!rowsMap.has(y)) rowsMap.set(y, []);
                rowsMap.get(y).push({ str, x, y });
            });

            const sortedYs = Array.from(rowsMap.keys()).sort((a, b) => b - a);
            sortedYs.forEach(y => {
                const rowItems = rowsMap.get(y).sort((a, b) => a.x - b.x);
                const lineText = rowItems.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
                if (!lineText) return;
                fullText += lineText + '\n';
                allRawLines.push(lineText);

                const hasData = /5\.\d\.\d{2}/.test(lineText) || /\b\d{1,3}(?:\.\d{3}){2,}\b/.test(lineText);
                const isHeader = !hasData && (/No\.?\s*Urut|Kode\s+Rekening|Kode\s+Program|Uraian/i.test(lineText) || (/Volume/i.test(lineText) && /Satuan/i.test(lineText)));
                if (isHeader) {
                    rowItems.forEach(it => {
                        const tok = it.str.trim();
                        if (/^(No\.?|Urut)$/i.test(tok) && !colBounds.detected) colBounds.noMaxX = Math.max(colBounds.noMaxX, it.x + 28);
                        if (/^Program$/i.test(tok)) { colBounds.progMinX = Math.max(0, it.x - 18); colBounds.progMaxX = it.x + 48; }
                        if (/^Uraian$/i.test(tok)) colBounds.uraianMinX = Math.max(colBounds.uraianMinX, it.x - 18);
                        if (/^Volume$/i.test(tok)) { colBounds.volX = it.x; colBounds.uraianMaxX = it.x - 10; colBounds.detected = true; }
                        if (/^Satuan$/i.test(tok)) colBounds.unitX = it.x;
                        if (/^(Tarif|Harga)$/i.test(tok) && !colBounds.tarifX) colBounds.tarifX = it.x;
                        if (/^Jumlah$/i.test(tok) && !colBounds.jumlahX) colBounds.jumlahX = it.x;
                    });
                    if (currentRecord) { allRecords.push(currentRecord); currentRecord = null; }
                    return;
                }

                if (/^RKAS perTahap/i.test(lineText) || /^Halaman\s+\d+\s+dari/i.test(lineText)) return;
                if (/^(Jumlah|Total|Komite Sekolah|Kepala Sekolah|Bendahara Sekolah|Mengetahui)/i.test(lineText)) {
                    if (currentRecord) { allRecords.push(currentRecord); currentRecord = null; }
                    return;
                }

                // Cek awal baris baru berbasis No Urut (mis. 36., 37., 38.) — jaga agar baris wrap "0024"/"0026" tetap gabung ke baris sebelumnya!
                const first = rowItems[0];
                const isWrappedSubCode = first && /^00\d{2}$/.test(first.str);
                const isNoUrutStart = first && !isWrappedSubCode && first.x <= colBounds.noMaxX + 28 && /^\d+\.?$/.test(first.str);
                const isCodeStart = first && !isWrappedSubCode && (/^5\s*\.\s*\d/.test(first.str) || /^\d{2}\s*\.\s*\d{2}\s*\.\s*\d{2}\.?$/.test(first.str));

                if (isNoUrutStart || (!currentRecord && isCodeStart)) {
                    if (currentRecord) allRecords.push(currentRecord);
                    currentRecord = { lines: [lineText], items: [...rowItems] };
                } else if (currentRecord) {
                    currentRecord.lines.push(lineText);
                    currentRecord.items.push(...rowItems);
                }
            });
        }
        if (currentRecord) allRecords.push(currentRecord);

        if (fullText.trim().length < 40) {
            loadingEl.classList.add('hidden');
            return showToast('PDF tampak seperti hasil scan gambar (tanpa teks). Gunakan PDF cetak langsung dari ARKAS.', 'warning');
        }

        // Ekstrak metadata sekolah
        const sMatch = fullText.match(/Nama Sekolah\s*:\s*([^\n]+)/i);
        const kabMatch = fullText.match(/Kabupaten\s*:\s*([^\n]+)/i);
        const almMatch = fullText.match(/Alamat\s*:\s*([^\n]+)/i);
        const nipMatch = fullText.match(/Kepala Sekolah[\s\S]{0,160}?NIP[:\.\s]*(\d{15,20})/i);
        if (sMatch) {
            document.getElementById('metaSchoolName').value = sMatch[1].trim();
            document.getElementById('metaDeliveryLoc').value = sMatch[1].trim();
        }
        if (almMatch || kabMatch) {
            const kec = (almMatch ? almMatch[1] : '').match(/Kec\.\s*[^,\n]+/i);
            const kab = kabMatch ? kabMatch[1].trim() : '';
            const addr = [kec ? kec[0].trim() : '', kab].filter(Boolean).join(' ');
            if (addr) document.getElementById('metaSchoolAddress').value = addr;
            if (kab) document.getElementById('metaCity').value = kab.replace(/^Kab\.\s*/i, '').trim();
        }
        if (nipMatch) document.getElementById('metaExecutorNip').value = nipMatch[1].trim();

        // Peta Kode Kegiatan (Kode Program) -> Nama Kegiatan (format Gambar 2: 03.03.16. Penyusunan Pembagian Tugas...)
        const activityMap = {};
        allRawLines.forEach(line => {
            if (/5\s*\.\s*\d\s*\.\s*\d{2}\s*\.\s*\d{2}/.test(line)) return;
            const code = extractProgramCode(line);
            if (!code) return;
            const lbl = cleanActivityName(line);
            if (lbl.length >= 4 && !activityMap[code]) activityMap[code] = lbl;
        });

        const unitRegex = /\b(orang\s*\/\s*hari|orang\s*\/\s*bulan|unit\s*\/\s*tahun|per\s*bungkus|eksemplar|lembaga|semester|triwulan|kegiatan|bungkus|sekolah|kaleng|lembar|tabung|karton|galon|paket|buah|unit|rim|botol|pack|dos|dus|roll|setel|stel|set|kg|gram|gr|ons|ton|m2|m3|meter|cm|liter|ltr|bulan|hari|jam|orang|lm2|lbr|bh|btg|batang|eks|zak|sak|tube|kotak|box|boks|lusin|kodi|pasang|psg|buku|bk|bks|strip|klg|krt|kali|kl|pax|porsi|titik|ruang|kelas|tahun|tahap|modul|ob|ok|oj)\b/i;

        const parsedItems = [];
        let curCode = '';
        let curAct = 'Kegiatan RKAS Lainnya';

        allRecords.forEach(rec => {
            const combined = rec.lines.join(' ').replace(/\s+/g, ' ').trim();
            const codeToks = [], progToks = [], rightToks = [], midToks = [];

            rec.items.forEach(it => {
                const tok = it.str.trim();
                if (it.x <= colBounds.noMaxX + 10 && /^\d+\.?$/.test(tok)) return;
                if (it.x >= colBounds.uraianMaxX - 10) { rightToks.push(it); return; }
                const inProgCol = colBounds.progMaxX > 0 && it.x >= colBounds.progMinX && it.x <= colBounds.progMaxX;
                const inCodeCol = colBounds.uraianMinX > 0 && it.x < colBounds.uraianMinX - 4;
                if (inProgCol) {
                    progToks.push(tok);
                    codeToks.push(tok);
                } else if (inCodeCol || /^5\s*\.\s*\d\s*\.\s*\d{2}/.test(tok) || /^00\d{2}$/.test(tok) || /^\d{2}\s*\.\s*\d{2}\s*\.\s*\d{2}\.?$/.test(tok)) {
                    codeToks.push(tok);
                } else {
                    midToks.push(tok);
                }
            });

            const rekMatch = combined.match(/(5\s*\.\s*\d\s*\.\s*\d{2}\s*\.\s*\d{2}\s*\.\s*\d{2})(?:[\.\s]*(\d{3,4}))?/);
            const rekCode = rekMatch ? (rekMatch[1].replace(/\s+/g, '') + (rekMatch[2] ? '.' + rekMatch[2] : '')) : '';
            const rightText = rightToks.map(t => t.str).join(' ').replace(/\s+/g, ' ').trim();
            const numSource = rightText || combined;
            const normNums = numSource.replace(/,\d{2}\b/g, '');
            const nums = (normNums.match(/\b\d{1,3}(?:\.\d{3})+\b|\b\d+\b/g) || []).map(s => parseInt(s.replace(/\./g, ''), 10)).filter(n => !isNaN(n) && n > 0);
            const unitMatch = numSource.match(unitRegex) || (rekMatch ? combined.match(unitRegex) : null);
            let unit = unitMatch ? unitMatch[1].toLowerCase().replace(/\s+/g, ' ') : 'buah';
            if (unit === 'lm2') unit = 'm2';
            if (unit === 'lbr') unit = 'lembar';

            let volume = 1, price = 0, found = false;
            if (colBounds.volX > 0 && colBounds.tarifX > 0 && rightToks.length >= 2) {
                const pNum = s => { const c = String(s || '').replace(/,\d{2}\b/g, '').replace(/\./g, '').trim(); return /^\d+$/.test(c) ? parseInt(c, 10) : 0; };
                const vT = rightToks.find(t => Math.abs(t.x - colBounds.volX) < 35 && pNum(t.str) > 0);
                const tT = rightToks.find(t => Math.abs(t.x - colBounds.tarifX) < 48 && pNum(t.str) >= 100);
                const jT = colBounds.jumlahX > 0 ? rightToks.find(t => Math.abs(t.x - colBounds.jumlahX) < 55 && pNum(t.str) >= 100) : null;
                if (vT && tT && (!jT || pNum(vT.str) * pNum(tT.str) === pNum(jT.str))) {
                    volume = pNum(vT.str); price = pNum(tT.str); found = true;
                }
            }
            if (!found) {
                for (let i = 0; i < nums.length && !found; i++) {
                    for (let j = 0; j < nums.length && !found; j++) {
                        if (i === j) continue;
                        for (let k = 0; k < nums.length && !found; k++) {
                            if (k === i || k === j) continue;
                            if (nums[i] * nums[j] === nums[k] && nums[j] >= 100 && (nums[i] <= nums[j] || unit === 'lembar')) {
                                volume = nums[i]; price = nums[j]; found = true;
                            }
                        }
                    }
                }
            }

            const actCodeFound = extractProgramCode(progToks.join(' ')) || extractProgramCode(codeToks.join(' ')) || extractProgramCode(combined);

            // Header kegiatan ARKAS (seperti baris 36, 38, 51 pada Gambar 2)
            if (!rekMatch && !found) {
                if (actCodeFound) {
                    curCode = actCodeFound;
                    const nm = cleanActivityName(midToks.join(' ') || combined);
                    if (nm.length >= 3) { activityMap[actCodeFound] = nm; curAct = nm; }
                    else if (activityMap[actCodeFound]) curAct = activityMap[actCodeFound];
                    else curAct = `Kegiatan ${actCodeFound}`;
                }
                return;
            }

            // Pastikan setiap barang selalu memakai Kode Program barisnya sendiri!
            const itemActCode = actCodeFound || curCode;
            if (actCodeFound) {
                curCode = actCodeFound;
                if (activityMap[actCodeFound]) curAct = activityMap[actCodeFound];
            }
            const itemActivity = itemActCode
                ? (activityMap[itemActCode] || (curCode === itemActCode ? curAct : `Kegiatan ${itemActCode}`))
                : curAct;

            if (!found && !unitMatch) return;
            if (!found && nums.length >= 2) { volume = nums[0]; price = nums[1]; }

            let name = cleanItemDescription(midToks.join(' ') || combined);
            if (!midToks.length) {
                name = name.replace(/\b\d+\s*(buah|paket|unit|rim|lembar|botol|pack|dos|dus|roll|set|kg|m2|bulan|hari|jam|kaleng|orang).*$/i, '').trim();
            }
            name = cleanItemDescription(name);

            if (name && name.length >= 2 && price > 0) {
                parsedItems.push({
                    id: parsedItems.length + 1,
                    rekCode: rekCode,
                    actCode: itemActCode,
                    activity: normalizeActivityKey(itemActivity),
                    name, volume, unit, price,
                    spec: guessSpec(name),
                    selected: false,
                    price1: price,
                    price2: Math.round(price * 1.05),
                    url1: '', url2: '', img1: null, img2: null
                });
            }
        });

        loadingEl.classList.add('hidden');
        event.target.value = '';

        if (!parsedItems.length) {
            showToast('Format tabel PDF tidak terdeteksi otomatis. Memuat data contoh ARKAS.', 'warning');
            return loadSampleRkas();
        }
        rkasItems = parsedItems;
        expandedActivities = {};
        activeActivityFilter = '__ALL__';
        const actCount = new Set(parsedItems.map(getGroupKey)).size;
        showToast(`Berhasil membaca ${parsedItems.length} barang dari ${actCount} kegiatan ARKAS!`, 'success');
        goToStep(2);
    } catch (err) {
        console.error(err);
        loadingEl.classList.add('hidden');
        showToast('Gagal membaca PDF. Pastikan file tidak terenkripsi.', 'error');
    }
}

// =========================================================
// STEP 2: DROPDOWN PER KEGIATAN ARKAS (0 MS DOM PATCHING!)
// =========================================================
function getActivityGroups() {
    const map = new Map();
    rkasItems.forEach(item => {
        const key = getGroupKey(item);
        if (!map.has(key)) map.set(key, { key, code: item.actCode || '', name: item.activity, items: [], total: 0 });
        const g = map.get(key);
        g.items.push(item);
        g.total += item.volume * item.price;
    });
    return Array.from(map.values());
}

function populateActivityDropdown() {
    const sel = document.getElementById('activityFilterSelect');
    const groups = getActivityGroups();
    let html = `<option value="__ALL__">-- Semua Kegiatan ARKAS (${groups.length} kegiatan · ${rkasItems.length} barang) --</option>`;
    groups.forEach(g => {
        const selCount = g.items.filter(i => i.selected).length;
        const badge = selCount > 0 ? ` [${selCount} dipilih]` : '';
        html += `<option value="${escapeHtml(g.key)}">${escapeHtml(g.key)} (${g.items.length} barang — ${formatRupiah(g.total)})${badge}</option>`;
    });
    sel.innerHTML = html;
    sel.value = groups.some(g => g.key === activeActivityFilter) ? activeActivityFilter : '__ALL__';
}

function onActivityDropdownChange(val) {
    activeActivityFilter = val;
    if (val !== '__ALL__') expandedActivities[val] = true; // Auto-buka kegiatan yang dipilih di dropdown!
    renderRkasByActivity();
}

function filterRkasDebounced() {
    clearTimeout(_searchTimer);
    _searchTimer = setTimeout(renderRkasByActivity, 90);
}

function toggleActivityGroup(actKey) {
    expandedActivities[actKey] = !expandedActivities[actKey];
    const body = document.querySelector(`[data-act-body="${CSS.escape(actKey)}"]`);
    const icon = document.querySelector(`[data-act-chev="${CSS.escape(actKey)}"]`);
    if (body && icon) {
        body.classList.toggle('hidden', !expandedActivities[actKey]);
        icon.classList.toggle('rotate-180', !!expandedActivities[actKey]);
    } else {
        renderRkasByActivity();
    }
}

function toggleAllActivities(expand) {
    getActivityGroups().forEach(g => { expandedActivities[g.key] = expand; });
    renderRkasByActivity();
}

function selectAllInActivity(actKey, checked, ev) {
    if (ev) ev.stopPropagation();
    rkasItems.forEach(i => { if (getGroupKey(i) === actKey) i.selected = checked; });
    populateActivityDropdown();
    updateStep2Summary();
    renderRkasByActivity();
}

// Patch langsung baris checkbox tanpa membangun ulang seluruh tabel (0 ms lag!)
function toggleSelectItem(id, checkboxEl) {
    const item = rkasItems.find(i => i.id === id);
    if (!item) return;
    item.selected = !!checkboxEl.checked;
    const row = document.getElementById(`rkas-row-${id}`);
    if (row) row.classList.toggle('bg-indigo-50/50', item.selected);
    updateStep2Summary();
    updateGroupBadge(getGroupKey(item));
}

function updateGroupBadge(actKey) {
    const items = rkasItems.filter(i => getGroupKey(i) === actKey);
    const n = items.filter(i => i.selected).length;
    const badge = document.querySelector(`[data-act-badge="${CSS.escape(actKey)}"]`);
    const card = document.querySelector(`[data-act-card="${CSS.escape(actKey)}"]`);
    if (badge) {
        badge.textContent = n > 0 ? `${n} dipilih` : '';
        badge.classList.toggle('hidden', n === 0);
    }
    if (card) {
        card.classList.toggle('border-indigo-300', n > 0);
        card.classList.toggle('border-slate-200', n === 0);
    }
}

function updateItemVolume(id, val) {
    const item = rkasItems.find(i => i.id === id);
    if (!item) return;
    item.volume = Math.max(1, parseInt(val, 10) || 1);
    const sub = document.getElementById(`rkas-sub-${id}`);
    if (sub) sub.textContent = formatRupiah(item.volume * item.price);
    updateStep2Summary();
}

function updateItemSpec(id, val) {
    const item = rkasItems.find(i => i.id === id);
    if (item) item.spec = val;
}

function updateStep2Summary() {
    const selected = rkasItems.filter(i => i.selected);
    const totalBudget = selected.reduce((sum, i) => sum + (i.volume * i.price), 0);
    document.getElementById('selectedCountBadge').textContent = selected.length;
    document.getElementById('selectedTotalBudget').textContent = `Alokasi Anggaran: ${formatRupiah(totalBudget)}`;
}

function renderRkasByActivity() {
    const container = document.getElementById('activityAccordionContainer');
    const query = (document.getElementById('searchRkasInput').value || '').toLowerCase().trim();
    const groups = getActivityGroups();
    updateStep2Summary();

    const filtered = groups.filter(g => {
        if (activeActivityFilter !== '__ALL__' && g.key !== activeActivityFilter) return false;
        if (!query) return true;
        return g.key.toLowerCase().includes(query) || g.items.some(i =>
            i.name.toLowerCase().includes(query) ||
            (i.rekCode || '').toLowerCase().includes(query) ||
            (i.actCode || '').toLowerCase().includes(query)
        );
    });

    if (!filtered.length) {
        container.innerHTML = `<div class="text-center py-10 text-slate-400 text-sm border border-dashed border-slate-200 rounded-2xl"><i class="fa-solid fa-magnifying-glass text-2xl mb-2 block"></i>Tidak ada kegiatan atau barang yang cocok.</div>`;
        return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(g => {
        const items = query ? g.items.filter(i => g.key.toLowerCase().includes(query) || i.name.toLowerCase().includes(query) || (i.rekCode || '').toLowerCase().includes(query)) : g.items;
        const selectedCount = g.items.filter(i => i.selected).length;
        const isOpen = query || activeActivityFilter !== '__ALL__' ? true : !!expandedActivities[g.key];

        const card = document.createElement('div');
        card.setAttribute('data-act-card', g.key);
        card.className = `rounded-2xl border transition overflow-hidden bg-white ${selectedCount > 0 ? 'border-indigo-300' : 'border-slate-200'}`;

        let rowsHtml = '';
        items.forEach((item, idx) => {
            rowsHtml += `
                <tr id="rkas-row-${item.id}" class="border-b border-slate-100 last:border-b-0 ${item.selected ? 'bg-indigo-50/50' : 'hover:bg-slate-50/70'}">
                    <td class="px-3 py-2.5 text-center">
                        <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="toggleSelectItem(${item.id}, this)" class="w-4 h-4 rounded accent-indigo-600 cursor-pointer">
                    </td>
                    <td class="px-2 py-2.5 text-xs text-slate-500 text-center">${idx + 1}.</td>
                    <td class="px-2.5 py-2.5 text-[11px] font-mono text-slate-500 whitespace-nowrap">${escapeHtml(item.rekCode || '-')}</td>
                    <td class="px-2.5 py-2.5 whitespace-nowrap"><span class="arkas-code-badge">${escapeHtml(item.actCode || '-')}</span></td>
                    <td class="px-3 py-2.5 text-sm font-semibold text-slate-900">${escapeHtml(item.name)}</td>
                    <td class="px-2.5 py-2.5 w-20">
                        <input type="number" min="1" value="${item.volume}" onchange="updateItemVolume(${item.id}, this.value)" class="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-center outline-none focus:ring-2 focus:ring-indigo-500">
                    </td>
                    <td class="px-2.5 py-2.5 text-xs text-slate-600 whitespace-nowrap">${escapeHtml(item.unit)}</td>
                    <td class="px-2.5 py-2.5 text-xs text-slate-700 whitespace-nowrap">${formatRupiah(item.price)}</td>
                    <td id="rkas-sub-${item.id}" class="px-2.5 py-2.5 text-xs font-bold text-slate-900 whitespace-nowrap">${formatRupiah(item.volume * item.price)}</td>
                    <td class="px-2.5 py-2.5 min-w-[160px]">
                        <input type="text" value="${escapeHtml(item.spec)}" onchange="updateItemSpec(${item.id}, this.value)" class="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500">
                    </td>
                </tr>
            `;
        });

        card.innerHTML = `
            <div onclick="toggleActivityGroup('${escapeHtml(g.key).replace(/'/g, "\\'")}')" class="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/80 transition select-none">
                <div class="flex items-center gap-3 min-w-0">
                    ${g.code ? `<span class="arkas-code-badge text-xs">${escapeHtml(g.code)}.</span>` : ''}
                    <div class="min-w-0">
                        <div class="text-sm font-extrabold text-slate-900 leading-snug">${escapeHtml(g.name)}</div>
                        <div class="text-xs text-slate-500 mt-0.5">
                            ${g.items.length} jenis barang &bull; Total: <strong>${formatRupiah(g.total)}</strong>
                            <span data-act-badge="${escapeHtml(g.key)}" class="ml-1.5 inline-flex items-center px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-[11px] ${selectedCount > 0 ? '' : 'hidden'}">${selectedCount > 0 ? `${selectedCount} dipilih` : ''}</span>
                        </div>
                    </div>
                </div>
                <div class="flex items-center gap-2">
                    <button type="button" onclick="selectAllInActivity('${escapeHtml(g.key).replace(/'/g, "\\'")}', true, event)" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold">Pilih Semua</button>
                    <button type="button" onclick="selectAllInActivity('${escapeHtml(g.key).replace(/'/g, "\\'")}', false, event)" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold">Reset</button>
                    <span data-act-chev="${escapeHtml(g.key)}" class="w-7 h-7 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center transition-transform ${isOpen ? 'rotate-180' : ''}">
                        <i class="fa-solid fa-chevron-down text-xs"></i>
                    </span>
                </div>
            </div>
            <div data-act-body="${escapeHtml(g.key)}" class="border-t border-slate-200 overflow-x-auto ${isOpen ? '' : 'hidden'}">
                <table class="w-full text-left border-collapse">
                    <thead>
                        <tr class="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                            <th class="px-3 py-2 text-center w-10">Pilih</th>
                            <th class="px-2 py-2 text-center w-8">No.</th>
                            <th class="px-2.5 py-2">Kode Rekening</th>
                            <th class="px-2.5 py-2">Kode Keg.</th>
                            <th class="px-3 py-2">Uraian Barang / Jasa</th>
                            <th class="px-2.5 py-2">Vol</th>
                            <th class="px-2.5 py-2">Satuan</th>
                            <th class="px-2.5 py-2">Tarif Harga</th>
                            <th class="px-2.5 py-2">Jumlah</th>
                            <th class="px-2.5 py-2">Spesifikasi</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
        `;
        frag.appendChild(card);
    });

    container.innerHTML = '';
    container.appendChild(frag);
}

// Tambah item manual
function openAddItemModal() { document.getElementById('addItemModal').classList.remove('hidden'); }
function closeAddItemModal() { document.getElementById('addItemModal').classList.add('hidden'); }
function saveManualItem() {
    const actCode = (document.getElementById('manualActCode').value || '').replace(/\.$/, '').trim();
    const activity = normalizeActivityKey(document.getElementById('manualActivity').value || 'Kegiatan Lainnya');
    const name = cleanItemDescription(document.getElementById('manualName').value);
    const volume = Math.max(1, parseInt(document.getElementById('manualVolume').value, 10) || 1);
    const unit = document.getElementById('manualUnit').value.trim() || 'buah';
    const price = Math.max(0, parseInt(document.getElementById('manualPrice').value, 10) || 0);
    const spec = document.getElementById('manualSpec').value.trim() || guessSpec(name);
    if (!name) return showToast('Masukkan uraian barang/jasa.', 'warning');

    const newId = rkasItems.length ? Math.max(...rkasItems.map(i => i.id)) + 1 : 1;
    const item = { id: newId, rekCode: '-', actCode, activity, name, volume, unit, price, spec, selected: true, price1: price, price2: Math.round(price * 1.05), url1: '', url2: '', img1: null, img2: null };
    rkasItems.unshift(item);
    expandedActivities[getGroupKey(item)] = true;
    closeAddItemModal();
    populateActivityDropdown();
    renderRkasByActivity();
    showToast(`Item "${name}" ditambahkan.`, 'success');
}

// =========================================================
// STEP 3: 2 TOKO, AMBIL DATA ASLI & KARTU PRODUK (GAMBAR 2)
// =========================================================
function isGenericSiteDesc(text) {
    const s = String(text || '').toLowerCase();
    if (!s || s.length < 8) return true;
    return /(toko\s*ladang|tokoladang|situs\s+pengadaan\s+sekolah|terlengkap\s+dan\s+terpercaya|belanja\s+online|jual\s+beli\s+online|marketplace|siplah\s+(?:blibli|telkom|eureka|pesona|intan|toko)|dapatkan\s+harga\s+terbaik|temukan\s+berbagai\s+produk|kemdikbud|kemendikbud)/i.test(s);
}

function summarizeSpecToOneSentence(raw, fallbackName = '') {
    if (isGenericSiteDesc(raw)) return fallbackName ? guessSpec(fallbackName) : '';
    let s = String(raw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/[\r\n\t]+/g, ', ')
        .replace(/(?:^|,\s*)(?:[-•*●▪]|\d+[\.\)])\s*/g, ', ')
        .replace(/\s*[,;|]+\s*/g, ', ')
        .replace(/,{2,}/g, ', ')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[\s,.\-:;]+|[\s,.\-:;]+$/g, '')
        .trim();
    if (!s || s.length < 6) return fallbackName ? guessSpec(fallbackName) : '';
    if (s.length > 165) {
        s = s.slice(0, 165).replace(/\s+\S*$/, '').replace(/[,;:\-]+$/, '');
    }
    if (!/[.!?]$/.test(s)) s += '.';
    return s;
}

// Bangun variasi kata kunci fuzzy/mirip untuk pencarian di link toko
function buildSearchKeywords(itemName) {
    const base = cleanItemDescription(itemName || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    const stop = { dan: 1, yang: 1, untuk: 1, dengan: 1, dari: 1, ukuran: 1, biasa: 1, standar: 1, dll: 1, per: 1, isi: 1 };
    const candidates = [];
    const pushUniq = s => {
        const clean = String(s || '').replace(/[-–—/]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (clean.length >= 2 && !candidates.some(c => c.toLowerCase() === clean.toLowerCase())) {
            candidates.push(clean);
        }
    };
    pushUniq(base);
    // Jika format "Kertas Karton - Kertas Manila", ambil bagian setelah tanda hubung
    if (/[-–—]/.test(base)) {
        const parts = base.split(/[-–—]/).map(p => p.trim()).filter(Boolean);
        if (parts.length > 1) pushUniq(parts[parts.length - 1]);
    }
    // Kata kunci inti (2-3 kata signifikan tanpa stopword)
    const core = base.replace(/[-–—/]+/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !stop[w.toLowerCase()]);
    if (core.length >= 3) pushUniq(core.slice(0, 3).join(' '));
    if (core.length >= 2) pushUniq(core.slice(0, 2).join(' '));
    return candidates;
}

function buildProductTargetUrl(item, storeNum, keywordOverride = '') {
    const specificUrl = item ? (storeNum === 1 ? item.url1 : item.url2) : '';
    if (!keywordOverride && specificUrl && specificUrl.trim()) return specificUrl.trim();
    const storeUrl = (document.getElementById(`store${storeNum}Url`).value || '').trim();
    if (!storeUrl) return specificUrl ? specificUrl.trim() : '';
    const keyword = keywordOverride || buildSearchKeywords(item?.name || '')[0] || '';
    if (!keyword) return storeUrl;
    try {
        const parsed = new URL(storeUrl);
        if (!keywordOverride && /\/(product|produk|item|barang|p)\//i.test(parsed.pathname)) return storeUrl;
        const h = parsed.hostname.toLowerCase();
        if (h.includes('siplah.blibli.com') || h.includes('blibli.com')) {
            return `https://siplah.blibli.com/search?searchTerm=${encodeURIComponent(keyword)}`;
        }
        if (h.includes('siplahtelkom.com') || h.includes('tokoladang.co.id') || h.includes('shopee.co.id') || h.includes('pesonaedu.id')) {
            parsed.searchParams.set('keyword', keyword);
        } else {
            parsed.searchParams.set('q', keyword);
        }
        return parsed.toString();
    } catch (_) { return storeUrl; }
}

function openStoreUrl(n) {
    const url = document.getElementById(`store${n}Url`).value.trim();
    if (!url) return showToast('Masukkan link toko terlebih dahulu.', 'warning');
    window.open(url, '_blank', 'noopener,noreferrer');
}

function openProductUrl(id, n) {
    const item = rkasItems.find(i => i.id === id);
    const url = buildProductTargetUrl(item, n);
    if (!url) return showToast('Masukkan link toko atau link produk.', 'warning');
    window.open(url, '_blank', 'noopener,noreferrer');
}

function syncStoreLabels() {
    const s1 = document.getElementById('store1Name').value.trim() || 'Toko 1';
    const s2 = document.getElementById('store2Name').value.trim() || 'Toko 2';
    document.querySelectorAll('.js-store1-label').forEach(el => el.textContent = `${s1} (Produk I)`);
    document.querySelectorAll('.js-store2-label').forEach(el => el.textContent = `${s2} (Produk II)`);
}

function updateStorePrice(id, n, val) {
    const item = rkasItems.find(i => i.id === id);
    if (!item) return;
    const v = Math.max(0, parseInt(val, 10) || 0);
    if (n === 1) item.price1 = v; else item.price2 = v;
    const dpp = document.getElementById(`dpp-${id}-${n}`);
    if (dpp) dpp.textContent = `DPP nilai lain: ${formatRupiah(hitungDppNilaiLain(v), false)}`;
}

function updateProductUrl(id, n, val) {
    const item = rkasItems.find(i => i.id === id);
    if (!item) return;
    if (n === 1) item.url1 = val.trim(); else item.url2 = val.trim();
}

function setPasteTarget(id, n) {
    activePasteTarget = { itemId: id, storeNum: n };
    document.querySelectorAll('.js-paste-zone').forEach(el => el.classList.remove('border-blue-500', 'bg-blue-50/40', 'border-purple-500', 'bg-purple-50/40'));
    const z = document.getElementById(`pasteZone-${id}-${n}`);
    if (z) z.classList.add(n === 1 ? 'border-blue-500' : 'border-purple-500', n === 1 ? 'bg-blue-50/40' : 'bg-purple-50/40');
    showToast('Slot aktif! Tekan Ctrl+V untuk menempel foto atau screenshot produk.', 'info');
}

function removeSlotImage(id, n) {
    const item = rkasItems.find(i => i.id === id);
    if (!item) return;
    if (n === 1) { item.img1 = null; item.img1Wide = false; }
    else { item.img2 = null; item.img2Wide = false; }
    renderComparisonMatrix();
}

async function setSlotImage(id, n, dataUrl, meta = {}) {
    const item = rkasItems.find(i => i.id === id);
    if (!item) return;
    const aspect = await checkImageAspect(dataUrl);
    if (n === 1) { item.img1 = dataUrl; item.img1Wide = aspect.wide; }
    else { item.img2 = dataUrl; item.img2Wide = aspect.wide; }
    renderComparisonMatrix();
    if (aspect.wide && !meta.silent) {
        showToast('Gambar tampak melebar seperti layar penuh! Klik tombol "Crop" → pilih rasio "Kartu SIPLah (3:4)".', 'warning');
    }
}

function renderComparisonMatrix() {
    const container = document.getElementById('comparisonMatrixContainer');
    const selected = rkasItems.filter(i => i.selected);
    const s1 = document.getElementById('store1Name').value.trim() || 'Toko 1';
    const s2 = document.getElementById('store2Name').value.trim() || 'Toko 2';
    container.innerHTML = '';

    selected.forEach((item, idx) => {
        const slotHtml = (n, storeName, accent) => {
            const img = n === 1 ? item.img1 : item.img2;
            const isWide = n === 1 ? item.img1Wide : item.img2Wide;
            const price = n === 1 ? item.price1 : item.price2;
            const url = n === 1 ? item.url1 : item.url2;
            const isActive = activePasteTarget && activePasteTarget.itemId === item.id && activePasteTarget.storeNum === n;
            return `
                <div class="bg-white rounded-xl border border-${accent}-100 p-3.5 space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                        <span class="js-store${n}-label text-xs font-bold text-${accent}-700">${escapeHtml(storeName)} (Produk ${n === 1 ? 'I' : 'II'})</span>
                        <div class="flex flex-wrap items-center gap-1">
                            <button type="button" onclick="fetchProductCardFromUrl(${item.id}, ${n})" title="Ambil foto & harga asli dari link" class="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold">
                                <i class="fa-solid fa-link"></i> Ambil Link
                            </button>
                            <button type="button" onclick="openCardBuilder(${item.id}, ${n})" title="Rakit kartu produk SIPLah (format Gambar 2)" class="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-[11px] font-bold">
                                <i class="fa-solid fa-id-card"></i> Kartu SIPLah
                            </button>
                            <button type="button" onclick="captureScreenForSlot(${item.id}, ${n})" title="Tangkap tab toko + Crop Kartu 3:4" class="px-2 py-1 rounded-lg bg-${accent}-50 hover:bg-${accent}-100 text-${accent}-700 text-[11px] font-semibold">
                                <i class="fa-solid fa-desktop"></i> Layar
                            </button>
                            <label class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer">
                                <i class="fa-solid fa-upload"></i> File
                                <input type="file" accept="image/*" class="hidden" onchange="uploadImageForSlot(event, ${item.id}, ${n})">
                            </label>
                        </div>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <input type="url" value="${escapeHtml(url || '')}" oninput="updateProductUrl(${item.id}, ${n}, this.value)" placeholder="Paste link produk SIPLah spesifik (disarankan)" class="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-${accent}-500">
                        <button type="button" onclick="openProductUrl(${item.id}, ${n})" title="Buka pencarian barang di toko" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs"><i class="fa-solid fa-magnifying-glass"></i></button>
                    </div>
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-1.5 flex-1">
                            <label class="text-xs text-slate-500 shrink-0">Harga:</label>
                            <input type="number" value="${price}" oninput="updateStorePrice(${item.id}, ${n}, this.value)" class="w-full px-2.5 py-1 rounded-lg border border-slate-300 text-sm font-bold text-slate-800 outline-none">
                        </div>
                        <span id="dpp-${item.id}-${n}" class="text-[11px] text-slate-500 whitespace-nowrap">DPP nilai lain: ${formatRupiah(hitungDppNilaiLain(price), false)}</span>
                    </div>
                    <div id="pasteZone-${item.id}-${n}" onclick="setPasteTarget(${item.id}, ${n})" class="js-paste-zone relative h-56 rounded-xl border-2 border-dashed ${isActive ? `border-${accent}-500 bg-${accent}-50/40` : 'border-slate-300 bg-slate-50'} flex items-center justify-center overflow-hidden p-2 cursor-pointer transition">
                        ${img
                            ? `<img src="${img}" alt="${escapeHtml(item.name)}" class="max-h-full max-w-full object-contain rounded shadow-sm bg-white">
                               ${isWide ? `<button type="button" onclick="event.stopPropagation(); openCropForSlot(${item.id}, ${n})" class="absolute bottom-2 left-2 right-2 px-2 py-1 rounded-lg bg-amber-500 text-white text-[10.5px] font-bold shadow"><i class="fa-solid fa-triangle-exclamation mr-1"></i> Gambar terlalu lebar (layar penuh) — Klik Crop Kartu 3:4!</button>` : ''}
                               <div class="absolute top-2 right-2 flex gap-1">
                                   <button type="button" onclick="event.stopPropagation(); openCropForSlot(${item.id}, ${n})" class="px-2 py-1 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white text-[10px] font-semibold"><i class="fa-solid fa-crop-simple"></i> Crop</button>
                                   <button type="button" onclick="event.stopPropagation(); removeSlotImage(${item.id}, ${n})" class="px-2 py-1 rounded-lg bg-rose-600/85 hover:bg-rose-600 text-white text-[10px] font-semibold"><i class="fa-solid fa-trash"></i></button>
                               </div>`
                            : `<div id="slotPlaceholder-${item.id}-${n}" class="text-center text-slate-400 text-xs px-4">
                                   <i class="fa-regular fa-image text-2xl mb-1.5 block"></i>
                                   Belum ada kartu produk <b>${escapeHtml(item.name)}</b>.<br>
                                   Klik <b>Kartu SIPLah</b> (format Gambar 2), <b>Ambil Link</b>, <b>Layar</b>, atau klik &amp; <b>Ctrl+V</b>.
                               </div>`
                        }
                    </div>
                </div>
            `;
        };

        const card = document.createElement('div');
        card.className = 'rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3';
        card.innerHTML = `
            <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div class="flex items-center gap-2.5">
                    <span class="w-7 h-7 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">${idx + 1}</span>
                    <div>
                        <div class="text-sm font-extrabold text-slate-900">${escapeHtml(item.name)}</div>
                        <div class="text-xs text-slate-500">${item.actCode ? `${escapeHtml(item.actCode)}. ` : ''}${item.volume} ${escapeHtml(item.unit)} &bull; Pagu RKAS: <strong>${formatRupiah(item.price)}</strong></div>
                    </div>
                </div>
            </div>
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                ${slotHtml(1, s1, 'blue')}
                ${slotHtml(2, s2, 'purple')}
            </div>
        `;
        container.appendChild(card);
    });
}

// Screenshot per barang: pilih produk paling cocok dari link toko -> screenshot halaman produk (3:4)
// Cadangan: foto produk -> Kartu SIPLah, lalu tangkap manual (Layar / Ctrl+V)
async function fetchProductCardFromUrl(itemId, storeNum, opts = { silent: false }) {
    const item = rkasItems.find(i => i.id === itemId);
    if (!item) return false;
    const specificUrl = ((storeNum === 1 ? item.url1 : item.url2) || '').trim();
    const storeUrl = (document.getElementById(`store${storeNum}Url`).value || '').trim();
    if (!specificUrl && !storeUrl) {
        if (!opts.silent) showToast('Masukkan link produk atau link toko terlebih dahulu.', 'warning');
        return false;
    }

    const setPh = html => { const ph = document.getElementById(`slotPlaceholder-${itemId}-${storeNum}`); if (ph) ph.innerHTML = html; };
    setPh(`<i class="fa-solid fa-spinner fa-spin text-2xl text-emerald-600 mb-1.5 block"></i><span class="text-emerald-700 font-semibold">Mencari produk &amp; mengambil screenshot...</span>`);

    const keywords = buildSearchKeywords(item.name || '');
    const targetUrls = specificUrl
        ? [{ url: specificUrl, kw: item.name }]
        : keywords.slice(0, 2).map(kw => ({ url: buildProductTargetUrl(item, storeNum, kw), kw }));

    let shot = null, meta = null, lastErr = '', hintUrl = '';

    if (getGasUrl()) {
        // 1) Screenshot langsung produk yang cocok (proxy GAS + Microlink)
        for (const cand of targetUrls) {
            const res = await api('proxy.screenshotProduct', { url: cand.url, keyword: cand.kw });
            if (res.success && res.data && res.data.dataUrl) { shot = res.data; break; }
            lastErr = res.message || 'Tidak ada respons dari server GAS (cek GAS_URL & deploy ulang).';
            if (res.data && res.data.productUrl && !hintUrl) hintUrl = res.data.productUrl;
        }
        // 1b) Cadangan: server GAS kena batas kuota -> screenshot lewat IP browser sendiri
        if (!shot) {
            const direct = await microlinkShotDirect(hintUrl || targetUrls[0].url);
            if (direct.dataUrl) {
                shot = { dataUrl: direct.dataUrl, productUrl: hintUrl || targetUrls[0].url, resolved: !!hintUrl, needsCrop: !specificUrl && !hintUrl };
            } else if (direct.error) {
                lastErr += ' | ' + direct.error;
            }
        }
        // 2) Metadata (harga & spesifikasi) dari halaman produk yang terpilih
        const metaList = shot && shot.resolved ? [{ url: shot.productUrl, kw: item.name }] : targetUrls;
        for (const cand of metaList) {
            const res = await api('proxy.fetchProduct', { url: cand.url, keyword: cand.kw });
            if (!res.success || !res.data) continue;
            const cur = res.data;
            if (!meta || (cur.image && !meta.image) || (cur.price > 0 && !(meta.price > 0))) meta = cur;
            if (cur.image && !isGenericSiteLogo(cur.image) && cur.price > 0) break;
        }
    }

    if (meta && meta.price > 0) {
        if (storeNum === 1) item.price1 = meta.price; else item.price2 = meta.price;
    }
    if (meta && meta.spec && !isGenericSiteDesc(meta.spec)) {
        item.spec = summarizeSpecToOneSentence(meta.spec, item.name);
    } else if (!item.spec || isGenericSiteDesc(item.spec)) {
        item.spec = guessSpec(item.name);
    }

    // A) Screenshot produk berhasil
    if (shot) {
        // Simpan link produk terpilih agar bisa dicek/diganti user, lalu screenshot ulang bila perlu
        if (!specificUrl && shot.resolved && shot.productUrl) {
            if (storeNum === 1) item.url1 = shot.productUrl; else item.url2 = shot.productUrl;
        }
        if (shot.needsCrop && !opts.silent) {
            renderComparisonMatrix();
            openCropModal(shot.dataUrl, itemId, storeNum, 'card');
            showToast('Produk tidak bisa dipastikan otomatis. Crop kartu produk yang benar (3:4).', 'info');
            return true;
        }
        await setSlotImage(itemId, storeNum, shot.dataUrl, { silent: true });
        if (!opts.silent) {
            showToast(shot.resolved ? 'Screenshot produk yang cocok berhasil diambil!' : 'Screenshot halaman toko diambil. Cek & Crop bila perlu.', shot.resolved ? 'success' : 'info');
        }
        return true;
    }

    // B) Cadangan: foto produk asli -> Kartu SIPLah
    if (meta && meta.image && !isGenericSiteLogo(meta.image)) {
        let photoUrl = meta.image;
        if (getGasUrl()) {
            const imgRes = await api('proxy.fetchImageBase64', { url: meta.image });
            if (imgRes.success && imgRes.data?.dataUrl) photoUrl = imgRes.data.dataUrl;
        }
        const imgObj = await loadImageSafe(photoUrl);
        if (imgObj) {
            const storeName = document.getElementById(`store${storeNum}Name`).value.trim() || meta.storeName || '';
            const price = storeNum === 1 ? item.price1 : item.price2;
            const cardDataUrl = drawSiplahCardToDataUrl({
                photoImg: imgObj,
                title: item.name,
                price,
                dpp: hitungDppNilaiLain(price),
                rating: Number(meta.rating) || 0,
                sold: meta.sold || '',
                store: storeName
            });
            await setSlotImage(itemId, storeNum, cardDataUrl, { silent: true });
            if (!opts.silent) showToast('Screenshot gagal, kartu SIPLah dibuat dari foto & data link.', 'success');
            return true;
        }
    }

    // C) Manual
    renderComparisonMatrix();
    setPh(`
        <div class="text-center text-xs px-3 space-y-1.5">
            <div class="text-amber-700 font-bold"><i class="fa-solid fa-lock mr-1"></i> Screenshot otomatis gagal</div>
            <div class="text-slate-500">Isi <b>link produk</b> spesifik lalu klik tombol ini lagi, atau klik <b>Layar</b> / tekan <b>Ctrl+V</b> untuk tempel manual.</div>
            ${lastErr ? `<div class="text-[10.5px] text-rose-500 break-words">${escapeHtml(lastErr)}</div>` : ''}
        </div>`);
    if (!opts.silent) showToast('Screenshot otomatis gagal. Coba isi link produk spesifik atau tempel manual dengan Ctrl+V.', 'warning');
    return false;
}

// Screenshot langsung dari browser (kuota Microlink dihitung per IP pengguna, terpisah dari server GAS)
async function microlinkShotDirect(url) {
    try {
        const q = `https://api.microlink.io/?url=${encodeURIComponent(url)}&screenshot=true&meta=false&adblock=true&type=jpeg&waitUntil=networkidle2&waitForTimeout=2500&viewport.width=900&viewport.height=1200&viewport.deviceScaleFactor=1.5`;
        const r = await fetch(q);
        const j = await r.json().catch(() => null);
        if (!r.ok) return { error: `Microlink browser HTTP ${r.status}: ${(j && j.message) || ''}`.slice(0, 140) };
        const su = j && j.data && j.data.screenshot && j.data.screenshot.url;
        if (!su) return { error: 'Microlink browser: tidak ada screenshot' };
        try {
            const blob = await (await fetch(su)).blob();
            const dataUrl = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
            return { dataUrl };
        } catch (_) { return { dataUrl: su }; }
    } catch (e) {
        return { error: e.message || 'Gagal menghubungi Microlink dari browser' };
    }
}

async function captureAllRealFromUrls() {
    const selected = rkasItems.filter(i => i.selected);
    const btn = document.getElementById('btnCaptureAllReal');
    btn.disabled = true;
    let okCount = 0, total = 0;

    for (const item of selected) {
        for (const n of [1, 2]) {
            if (!buildProductTargetUrl(item, n)) continue;
            total++;
            btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Mengambil (${total})...`;
            if (await fetchProductCardFromUrl(item.id, n, { silent: true })) okCount++;
            // Jeda ringan agar API publik (Microlink/reader) tidak terkena rate-limit HTTP 429
            await new Promise(r => setTimeout(r, 1500));
        }
    }

    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Ambil Data &amp; Kartu Semua Link`;
    if (!total) showToast('Isi link Toko 1 / Toko 2 atau link produk terlebih dahulu.', 'warning');
    else showToast(`Berhasil mengambil ${okCount} dari ${total} screenshot/kartu toko.`, okCount > 0 ? 'success' : 'warning');
}

function loadImageSafe(url) {
    return new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const t = setTimeout(() => resolve(null), 10000);
        img.onload = () => { clearTimeout(t); resolve(img); };
        img.onerror = () => { clearTimeout(t); resolve(null); };
        img.src = url;
    });
}

// =========================================================
// KARTU PRODUK SIPLAH BUILDER (FORMAT PERSIS GAMBAR 2)
// =========================================================
function drawSiplahCardToDataUrl(cfg, targetCanvas = null) {
    const canvas = targetCanvas || document.createElement('canvas');
    canvas.width = 496;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');

    // Background & outer rounded border
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 496, 680);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 3;
    roundRect(ctx, 2, 2, 492, 676, 22);
    ctx.stroke();

    // Foto produk (area atas)
    if (cfg.photoImg) {
        const pad = 20, maxW = 456, maxH = 350;
        const scale = Math.min(maxW / cfg.photoImg.width, maxH / cfg.photoImg.height);
        const dw = cfg.photoImg.width * scale;
        const dh = cfg.photoImg.height * scale;
        ctx.drawImage(cfg.photoImg, pad + (maxW - dw) / 2, pad + (maxH - dh) / 2, dw, dh);
    } else {
        ctx.fillStyle = '#f8fafc';
        roundRect(ctx, 24, 24, 448, 340, 14);
        ctx.fill();
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 22px Inter, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Foto Produk Belum Diisi', 248, 200);
    }

    // Judul produk (maks 2 baris)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 28px Inter, Arial, sans-serif';
    const lines = wrapText(ctx, cfg.title || 'Nama Produk', 432, 2);
    lines.forEach((ln, i) => ctx.fillText(ln, 32, 412 + i * 34));

    // Bintang rating + Terjual
    const yStar = 412 + lines.length * 34 + 14;
    const rating = Math.max(0, Math.min(5, Number(cfg.rating) || 0));
    for (let s = 0; s < 5; s++) {
        ctx.fillStyle = s < rating ? '#f59e0b' : '#cbd5e1';
        drawStar(ctx, 44 + s * 32, yStar, 5, 12, 5.5);
    }
    if (cfg.sold) {
        ctx.fillStyle = '#64748b';
        ctx.font = '500 21px Inter, Arial, sans-serif';
        ctx.fillText(cfg.sold, 212, yStar + 7);
    }

    // Harga termasuk pajak (warna teal persis Gambar 2)
    const yPrice = yStar + 54;
    ctx.fillStyle = '#0d7377';
    ctx.font = '800 34px Inter, Arial, sans-serif';
    ctx.fillText(formatRupiah(cfg.price, false), 32, yPrice);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px Inter, Arial, sans-serif';
    ctx.fillText('*Harga termasuk pajak', 32, yPrice + 30);

    // DPP nilai lain
    ctx.fillStyle = '#475569';
    ctx.font = '500 20px Inter, Arial, sans-serif';
    ctx.fillText('DPP nilai lain:', 32, yPrice + 60);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 20px Inter, Arial, sans-serif';
    ctx.fillText(formatRupiah(cfg.dpp, false), 464, yPrice + 60);

    // Footer Nama Toko dengan ikon rumah
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 610);
    ctx.lineTo(476, 610);
    ctx.stroke();

    // Ikon rumah sederhana
    ctx.fillStyle = '#0d7377';
    ctx.beginPath();
    ctx.moveTo(32, 646); ctx.lineTo(46, 633); ctx.lineTo(60, 646); ctx.closePath(); ctx.fill();
    ctx.fillRect(36, 646, 20, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(43, 652, 6, 8);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '600 21px Inter, Arial, sans-serif';
    ctx.fillText((cfg.store || 'TOKO PENYEDIA').toUpperCase(), 72, 655);

    return canvas.toDataURL('image/png');
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function drawStar(ctx, cx, cy, spikes, outerR, innerR) {
    let rot = Math.PI / 2 * 3, step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i++) {
        ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR); rot += step;
        ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR); rot += step;
    }
    ctx.closePath();
    ctx.fill();
}

function wrapText(ctx, text, maxW, maxLines) {
    const words = String(text || '').split(/\s+/), lines = [];
    let line = '';
    for (const w of words) {
        const test = line ? line + ' ' + w : w;
        if (ctx.measureText(test).width > maxW && line) {
            lines.push(line);
            line = w;
            if (lines.length === maxLines - 1) break;
        } else { line = test; }
    }
    if (line) lines.push(line);
    return lines.slice(0, maxLines);
}

function openCardBuilder(itemId, storeNum) {
    const item = rkasItems.find(i => i.id === itemId);
    if (!item) return;
    cbState = { itemId, storeNum, photoImg: null, manualDpp: false };
    const price = storeNum === 1 ? item.price1 : item.price2;
    document.getElementById('cbTitle').value = item.name;
    document.getElementById('cbPrice').value = price;
    document.getElementById('cbDpp').value = hitungDppNilaiLain(price);
    document.getElementById('cbRating').value = 0;
    document.getElementById('cbSold').value = '';
    document.getElementById('cbStore').value = document.getElementById(`store${storeNum}Name`).value.trim();

    const existing = storeNum === 1 ? item.img1 : item.img2;
    if (existing) {
        const img = new Image();
        img.onload = () => { cbState.photoImg = img; updateCardPreview(); };
        img.src = existing;
    }
    updateCardPreview();
    document.getElementById('cardBuilderModal').classList.remove('hidden');
}

function closeCardBuilder() { document.getElementById('cardBuilderModal').classList.add('hidden'); }
function clearCardPhoto() { cbState.photoImg = null; updateCardPreview(); }

function onCardPhotoFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        const img = new Image();
        img.onload = () => { cbState.photoImg = img; updateCardPreview(); };
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
    event.target.value = '';
}

function updateCardPreview(isManualDpp = false) {
    const price = Math.max(0, parseInt(document.getElementById('cbPrice').value, 10) || 0);
    if (isManualDpp) cbState.manualDpp = true;
    else if (!cbState.manualDpp) document.getElementById('cbDpp').value = hitungDppNilaiLain(price);

    const dpp = Math.max(0, parseInt(document.getElementById('cbDpp').value, 10) || 0);
    drawSiplahCardToDataUrl({
        photoImg: cbState.photoImg,
        title: document.getElementById('cbTitle').value.trim(),
        price, dpp,
        rating: parseInt(document.getElementById('cbRating').value, 10) || 0,
        sold: document.getElementById('cbSold').value.trim(),
        store: document.getElementById('cbStore').value.trim()
    }, document.getElementById('cardBuilderCanvas'));
}

async function applyCardBuilder() {
    const price = Math.max(0, parseInt(document.getElementById('cbPrice').value, 10) || 0);
    const item = rkasItems.find(i => i.id === cbState.itemId);
    if (item) {
        if (cbState.storeNum === 1) item.price1 = price;
        else item.price2 = price;
    }
    const dataUrl = document.getElementById('cardBuilderCanvas').toDataURL('image/png');
    await setSlotImage(cbState.itemId, cbState.storeNum, dataUrl, { silent: true });
    closeCardBuilder();
    showToast('Kartu produk SIPLah (format Gambar 2) berhasil diterapkan!', 'success');
}

// =========================================================
// SCREEN CAPTURE, UPLOAD & PASTE (CTRL+V)
// =========================================================
async function captureScreenForSlot(itemId, storeNum) {
    if (!navigator.mediaDevices?.getDisplayMedia) {
        return showToast('Browser tidak mendukung tangkap layar. Gunakan File atau Ctrl+V.', 'warning');
    }
    try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'never' }, audio: false });
        const video = document.createElement('video');
        video.srcObject = stream;
        await video.play();
        await new Promise(r => setTimeout(r, 250));
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        stream.getTracks().forEach(t => t.stop());
        openCropModal(canvas.toDataURL('image/png'), itemId, storeNum, 'card');
        showToast('Layar ditangkap! Sesuaikan kotak "Kartu SIPLah (3:4)" di sekitar produk & harga.', 'success');
    } catch (err) {
        if (err.name !== 'NotAllowedError') showToast('Gagal menangkap layar.', 'warning');
    }
}

function uploadImageForSlot(event, itemId, storeNum) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => openCropModal(reader.result, itemId, storeNum, 'card');
    reader.readAsDataURL(file);
    event.target.value = '';
}

window.addEventListener('paste', (event) => {
    const items = (event.clipboardData || event.originalEvent.clipboardData)?.items;
    if (!items) return;
    for (const clip of items) {
        if (clip.type.indexOf('image') === -1) continue;
        const blob = clip.getAsFile();
        const reader = new FileReader();
        reader.onload = () => {
            if (!document.getElementById('cardBuilderModal').classList.contains('hidden')) {
                const img = new Image();
                img.onload = () => { cbState.photoImg = img; updateCardPreview(); showToast('Foto ditempel ke Kartu SIPLah!', 'success'); };
                img.src = reader.result;
                return;
            }
            if (currentStep === 3 && activePasteTarget) {
                setSlotImage(activePasteTarget.itemId, activePasteTarget.storeNum, reader.result);
            }
        };
        reader.readAsDataURL(blob);
        event.preventDefault();
        break;
    }
});

// =========================================================
// CROPPER INTERAKTIF (PRESET RASIO KARTU SIPLAH 3:4)
// =========================================================
function openCropForSlot(itemId, storeNum) {
    const item = rkasItems.find(i => i.id === itemId);
    const dataUrl = item ? (storeNum === 1 ? item.img1 : item.img2) : null;
    if (dataUrl) openCropModal(dataUrl, itemId, storeNum, 'card');
}

function openCropModal(dataUrl, itemId, storeNum, preset = 'card') {
    cropState = { itemId, storeNum, imageObj: null, dataUrl, preset, isDrawing: false, startX: 0, startY: 0, rect: null };
    const img = new Image();
    if (/^https?:\/\//i.test(dataUrl)) img.crossOrigin = 'anonymous';
    img.onload = () => {
        cropState.imageObj = img;
        const canvas = document.getElementById('cropCanvas');
        canvas.width = img.width; canvas.height = img.height;
        // Buat kotak seleksi awal rasio 3:4 bila preset kartu
        if (preset === 'card' && img.width > img.height * 1.1) {
            const h = img.height * 0.78, w = h * (3 / 4);
            cropState.rect = { x: (img.width - w) / 2, y: (img.height - h) / 2, w, h };
        }
        drawCropCanvas();
        document.getElementById('cropModal').classList.remove('hidden');
    };
    img.onerror = () => showToast('Gambar eksternal memblokir Crop CORS. Gunakan tombol "Layar" atau Ctrl+V.', 'warning');
    img.src = dataUrl;
}

function setCropPreset(preset) {
    cropState.preset = preset;
    if (cropState.imageObj && preset !== 'free') {
        const img = cropState.imageObj;
        const ratio = preset === 'card' ? 3 / 4 : 1;
        const h = Math.min(img.height * 0.8, (img.width * 0.8) / ratio);
        const w = h * ratio;
        cropState.rect = { x: (img.width - w) / 2, y: (img.height - h) / 2, w, h };
        drawCropCanvas();
    }
}

function closeCropModal() { document.getElementById('cropModal').classList.add('hidden'); cropState.isDrawing = false; }

function drawCropCanvas() {
    const canvas = document.getElementById('cropCanvas');
    const ctx = canvas.getContext('2d');
    if (!cropState.imageObj) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cropState.imageObj, 0, 0);
    if (cropState.rect && cropState.rect.w > 5 && cropState.rect.h > 5) {
        const { x, y, w, h } = cropState.rect;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
        ctx.fillRect(0, 0, canvas.width, y);
        ctx.fillRect(0, y + h, canvas.width, canvas.height - (y + h));
        ctx.fillRect(0, y, x, h);
        ctx.fillRect(x + w, y, canvas.width - (x + w), h);
        ctx.strokeStyle = '#14b8a6';
        ctx.lineWidth = Math.max(3, Math.round(canvas.width / 260));
        ctx.strokeRect(x, y, w, h);
    }
}

(function initCropEvents() {
    const canvas = document.getElementById('cropCanvas');
    const pt = (cx, cy) => {
        const r = canvas.getBoundingClientRect();
        return { x: Math.max(0, Math.min(canvas.width, (cx - r.left) * (canvas.width / r.width))), y: Math.max(0, Math.min(canvas.height, (cy - r.top) * (canvas.height / r.height))) };
    };
    const start = (cx, cy) => { const p = pt(cx, cy); cropState.isDrawing = true; cropState.startX = p.x; cropState.startY = p.y; cropState.rect = { x: p.x, y: p.y, w: 0, h: 0 }; };
    const move = (cx, cy) => {
        if (!cropState.isDrawing) return;
        const p = pt(cx, cy);
        let w = Math.abs(p.x - cropState.startX);
        let h = Math.abs(p.y - cropState.startY);
        if (cropState.preset === 'card') h = w * (4 / 3);
        if (cropState.preset === 'square') h = w;
        cropState.rect = { x: p.x < cropState.startX ? cropState.startX - w : cropState.startX, y: p.y < cropState.startY ? cropState.startY - h : cropState.startY, w, h };
        drawCropCanvas();
    };
    const end = () => { cropState.isDrawing = false; };
    canvas.addEventListener('mousedown', e => start(e.clientX, e.clientY));
    window.addEventListener('mousemove', e => move(e.clientX, e.clientY));
    window.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', e => { if (e.touches.length === 1) { e.preventDefault(); start(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
    canvas.addEventListener('touchmove', e => { if (cropState.isDrawing && e.touches.length === 1) { e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
    canvas.addEventListener('touchend', end);
})();

async function useFullImageWithoutCrop() {
    if (cropState.dataUrl) await setSlotImage(cropState.itemId, cropState.storeNum, cropState.dataUrl);
    closeCropModal();
}

async function applyCropSelection() {
    if (!cropState.imageObj || !cropState.rect || cropState.rect.w < 10 || cropState.rect.h < 10) return useFullImageWithoutCrop();
    const { x, y, w, h } = cropState.rect;
    const out = document.createElement('canvas');
    out.width = Math.round(w); out.height = Math.round(h);
    out.getContext('2d').drawImage(cropState.imageObj, x, y, w, h, 0, 0, out.width, out.height);
    try {
        await setSlotImage(cropState.itemId, cropState.storeNum, out.toDataURL('image/jpeg', 0.92), { silent: true });
        closeCropModal();
        showToast('Area kartu produk & harga berhasil dipotong!', 'success');
    } catch (_) {
        closeCropModal();
        showToast('CORS memblokir pemotongan. Gunakan tombol Layar atau Ctrl+V.', 'warning');
    }
}

// =========================================================
// STEP 4: DOKUMEN RESMI, WORD (.DOC) & GAS DOC ENGINE
// =========================================================
function buildDocumentData() {
    const selected = rkasItems.filter(i => i.selected);
    const totalBudget = selected.reduce((sum, i) => sum + (i.volume * i.price), 0);
    const val = id => document.getElementById(id).value.trim();
    const itemsListHtml = selected.map(i => `${escapeHtml(cleanItemDescription(i.name))}, ${i.volume} ${escapeHtml(i.unit)}`).join('<br>');
    const specsListHtml = selected.map(i => {
        const sp = (!i.spec || isGenericSiteDesc(i.spec)) ? guessSpec(i.name) : i.spec;
        return escapeHtml(sp);
    }).join('<br>');
    const prices1Html = selected.map(i => formatRupiah(i.price1)).join('<br>');
    const prices2Html = selected.map(i => formatRupiah(i.price2)).join('<br>');
    return {
        selected, totalBudget,
        schoolName: val('metaSchoolName'), schoolAddress: val('metaSchoolAddress'),
        category: val('metaCategory'), deliveryLoc: val('metaDeliveryLoc') || val('metaSchoolName'),
        city: val('metaCity'), formattedDate: formatIndonesianDate(val('metaDocDate')),
        executorName: val('metaExecutorName'), executorNip: val('metaExecutorNip'),
        reqHtml: escapeHtml(val('metaRequirements')).replace(/\n/g, '<br>'),
        store1Name: val('store1Name') || 'Penyedia I', store1Delivery: val('store1Delivery') || '-', store1Address: val('store1Address') || '-',
        store2Name: val('store2Name') || 'Penyedia II', store2Delivery: val('store2Delivery') || '-', store2Address: val('store2Address') || '-',
        itemsListHtml, specsListHtml, prices1Html, prices2Html
    };
}

function renderDocuments() {
    const d = buildDocumentData();
    const imgs = (n) => `<div class="doc-img-grid">${d.selected.map(i => {
        const src = n === 1 ? i.img1 : i.img2;
        return src
            ? `<div class="doc-img-box"><img src="${src}" alt="${escapeHtml(i.name)}"></div>`
            : `<div class="doc-img-box doc-img-empty">Belum ada<br>${escapeHtml(i.name)}</div>`;
    }).join('')}</div>`;

    document.getElementById('documentPreviewContainer').innerHTML = `
        <div class="doc-page">
            <div style="text-align:center;font-size:11.5pt;margin-bottom:14px;">DOKUMEN PERENCANAAN</div>
            <table class="doc-meta-table">
                <tr><td style="width:32%;">Nama Satuan Pendidikan</td><td style="width:2%;">:</td><td>${escapeHtml(d.schoolName)}</td></tr>
                <tr><td>Alamat Satuan Pendidikan</td><td>:</td><td>${escapeHtml(d.schoolAddress)}</td></tr>
                <tr><td>Kategori Barang/Jasa</td><td>${d.category ? ':' : ''}</td><td>${escapeHtml(d.category)}</td></tr>
            </table>
            <table class="doc-table">
                <thead><tr><th style="width:7%;">No</th><th style="width:32%;">Jenis</th><th style="width:61%;">Keterangan</th></tr></thead>
                <tbody>
                    <tr><td style="text-align:center;">1</td><td>Jumlah barang/jasa</td><td>${d.itemsListHtml}</td></tr>
                    <tr><td style="text-align:center;">2</td><td>Spesifikasi/ruang lingkup barang/jasa</td><td>${d.specsListHtml}</td></tr>
                    <tr><td style="text-align:center;">3</td><td>Waktu serah terima</td><td>${escapeHtml(d.formattedDate)}</td></tr>
                    <tr><td style="text-align:center;">4</td><td>Lokasi serah terima</td><td>${escapeHtml(d.deliveryLoc)}</td></tr>
                    <tr><td style="text-align:center;">5</td><td>Alokasi anggaran</td><td>${formatRupiah(d.totalBudget)}</td></tr>
                    <tr><td style="text-align:center;">6</td><td>Persyaratan penyedia</td><td>${d.reqHtml}</td></tr>
                </tbody>
            </table>
            <div style="margin-top:26px;display:flex;justify-content:flex-end;">
                <div style="width:240px;text-align:center;">
                    <div>${escapeHtml(d.city)}, ${escapeHtml(d.formattedDate)}</div><div>Pelaksana</div>
                    <div style="height:68px;"></div>
                    <div>${escapeHtml(d.executorName)}</div><div>NIP. ${escapeHtml(d.executorNip)}</div>
                </div>
            </div>
        </div>
        <div class="doc-page">
            <div style="text-align:center;font-size:11.5pt;margin-bottom:14px;">DOKUMEN HASIL PEMBANDINGAN</div>
            <table class="doc-meta-table">
                <tr><td style="width:28%;">Nama Satuan Pendidikan</td><td style="width:2%;">:</td><td>${escapeHtml(d.schoolName)}</td></tr>
            </table>
            <table class="doc-table">
                <thead><tr><th style="width:16%;"></th><th style="width:42%;">Produk I</th><th style="width:42%;">Produk II</th></tr></thead>
                <tbody>
                    <tr><td>Nama Calon Penyedia</td><td>${escapeHtml(d.store1Name)}</td><td>${escapeHtml(d.store2Name)}</td></tr>
                    <tr><td>Nama Produk</td><td>${d.itemsListHtml}</td><td>${d.itemsListHtml}</td></tr>
                    <tr><td>Gambar Produk</td><td>${imgs(1)}</td><td>${imgs(2)}</td></tr>
                    <tr><td>Harga Satuan</td><td>${d.prices1Html}</td><td>${d.prices2Html}</td></tr>
                    <tr><td>Spesifikasi</td><td>${d.specsListHtml}</td><td>${d.specsListHtml}</td></tr>
                    <tr><td>Estimasi Pengiriman</td><td>${escapeHtml(d.store1Delivery)}</td><td>${escapeHtml(d.store2Delivery)}</td></tr>
                    <tr><td>Alamat Calon Penyedia</td><td>${escapeHtml(d.store1Address)}</td><td>${escapeHtml(d.store2Address)}</td></tr>
                </tbody>
            </table>
            <div style="margin-top:26px;display:flex;justify-content:flex-end;">
                <div style="width:240px;text-align:center;">
                    <div>${escapeHtml(d.city)}, ${escapeHtml(d.formattedDate)}</div><div>Pelaksana</div>
                    <div style="height:68px;"></div>
                    <div>${escapeHtml(d.executorName)}</div><div>NIP. ${escapeHtml(d.executorNip)}</div>
                </div>
            </div>
        </div>
    `;
}

function exportToWordDoc() {
    const d = buildDocumentData();
    const imgTbl = (n) => `<table style="width:100%;border:none;border-collapse:collapse;"><tr>${d.selected.map(i => {
        const src = n === 1 ? i.img1 : i.img2;
        return src
            ? `<td style="border:none;padding:3px;text-align:center;vertical-align:top;"><img src="${src}" width="132" style="border:1px solid #cbd5e1;height:auto;"></td>`
            : `<td style="border:1px dashed #cbd5e1;padding:6px;font-size:8pt;color:#64748b;text-align:center;">${escapeHtml(i.name)}</td>`;
    }).join('')}</tr></table>`;

    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><style>@page{size:A4;margin:1.6cm}body{font-family:Arial,sans-serif;font-size:10.5pt}table.m{width:100%;border-collapse:collapse}table.m th,table.m td{border:1px solid #000;padding:5px 7px;vertical-align:top}table.m th{background:#bfbfbf;text-align:center}.pb{page-break-before:always}</style></head><body>
    <p style="text-align:center;font-size:11.5pt;">DOKUMEN PERENCANAAN</p>
    <table style="border:none;width:100%;margin-bottom:10px;"><tr><td style="width:32%;">Nama Satuan Pendidikan</td><td style="width:3%;">:</td><td>${escapeHtml(d.schoolName)}</td></tr><tr><td>Alamat Satuan Pendidikan</td><td>:</td><td>${escapeHtml(d.schoolAddress)}</td></tr><tr><td>Kategori Barang/Jasa</td><td>${d.category ? ':' : ''}</td><td>${escapeHtml(d.category)}</td></tr></table>
    <table class="m"><tr><th style="width:7%;">No</th><th style="width:32%;">Jenis</th><th style="width:61%;">Keterangan</th></tr>
    <tr><td style="text-align:center;">1</td><td>Jumlah barang/jasa</td><td>${d.itemsListHtml}</td></tr>
    <tr><td style="text-align:center;">2</td><td>Spesifikasi/ruang lingkup barang/jasa</td><td>${d.specsListHtml}</td></tr>
    <tr><td style="text-align:center;">3</td><td>Waktu serah terima</td><td>${escapeHtml(d.formattedDate)}</td></tr>
    <tr><td style="text-align:center;">4</td><td>Lokasi serah terima</td><td>${escapeHtml(d.deliveryLoc)}</td></tr>
    <tr><td style="text-align:center;">5</td><td>Alokasi anggaran</td><td>${formatRupiah(d.totalBudget)}</td></tr>
    <tr><td style="text-align:center;">6</td><td>Persyaratan penyedia</td><td>${d.reqHtml}</td></tr></table>
    <br><table style="width:100%;border:none;"><tr><td style="width:58%;"></td><td style="width:42%;text-align:center;">${escapeHtml(d.city)}, ${escapeHtml(d.formattedDate)}<br>Pelaksana<br><br><br><br>${escapeHtml(d.executorName)}<br>NIP. ${escapeHtml(d.executorNip)}</td></tr></table>
    <div class="pb"></div>
    <p style="text-align:center;font-size:11.5pt;">DOKUMEN HASIL PEMBANDINGAN</p>
    <table style="border:none;width:100%;margin-bottom:10px;"><tr><td style="width:28%;">Nama Satuan Pendidikan</td><td style="width:3%;">:</td><td>${escapeHtml(d.schoolName)}</td></tr></table>
    <table class="m"><tr><th style="width:16%;"></th><th style="width:42%;">Produk I</th><th style="width:42%;">Produk II</th></tr>
    <tr><td>Nama Calon Penyedia</td><td>${escapeHtml(d.store1Name)}</td><td>${escapeHtml(d.store2Name)}</td></tr>
    <tr><td>Nama Produk</td><td>${d.itemsListHtml}</td><td>${d.itemsListHtml}</td></tr>
    <tr><td>Gambar Produk</td><td>${imgTbl(1)}</td><td>${imgTbl(2)}</td></tr>
    <tr><td>Harga Satuan</td><td>${d.prices1Html}</td><td>${d.prices2Html}</td></tr>
    <tr><td>Spesifikasi</td><td>${d.specsListHtml}</td><td>${d.specsListHtml}</td></tr>
    <tr><td>Estimasi Pengiriman</td><td>${escapeHtml(d.store1Delivery)}</td><td>${escapeHtml(d.store2Delivery)}</td></tr>
    <tr><td>Alamat Calon Penyedia</td><td>${escapeHtml(d.store1Address)}</td><td>${escapeHtml(d.store2Address)}</td></tr></table>
    <br><table style="width:100%;border:none;"><tr><td style="width:58%;"></td><td style="width:42%;text-align:center;">${escapeHtml(d.city)}, ${escapeHtml(d.formattedDate)}<br>Pelaksana<br><br><br><br>${escapeHtml(d.executorName)}<br>NIP. ${escapeHtml(d.executorNip)}</td></tr></table>
    </body></html>`;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Dokumen_Perencanaan_Pembandingan_${(d.schoolName || 'Sekolah').replace(/[^a-zA-Z0-9]+/g, '_')}.doc`;
    document.body.appendChild(a); a.click(); a.remove();
    showToast('Dokumen Word (.doc) berhasil diunduh!', 'success');
}

// =========================================================
// CLOUD SYNC (GAS REST API / SUPABASE), AUTH & DOC ENGINE
// =========================================================
async function loadCloudBootstrap(force = false) {
    const badge = document.getElementById('connBadge');
    if (!getGasUrl()) {
        if (badge) badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span> Mode Lokal`;
        return;
    }

    // SWR: tampilkan cache instan dulu
    if (!force) {
        const cached = cacheGet('boot');
        if (cached) applyBootstrap(cached, true);
    }
    const res = await api('getBootstrap');
    if (res.success && res.data) {
        cacheSet('boot', res.data);
        applyBootstrap(res.data, false);
    } else if (badge) {
        badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Offline`;
    }
}

function applyBootstrap(d, fromCache) {
    const badge = document.getElementById('connBadge');
    if (badge) {
        const lbl = d.db === 'supabase' ? 'Supabase' : 'Sheets';
        badge.className = 'hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200';
        badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> ${lbl}${fromCache ? ' (cache)' : ''}`;
    }
    if (d.settings) {
        const setVal = (id, v) => { if (v && document.getElementById(id)) document.getElementById(id).value = v; };
        setVal('metaSchoolName', d.settings.NAMA_SEKOLAH);
        setVal('metaSchoolAddress', d.settings.ALAMAT_SEKOLAH);
        setVal('metaCity', d.settings.KOTA_TTD);
        setVal('metaExecutorName', d.settings.NAMA_PELAKSANA);
        setVal('metaExecutorNip', d.settings.NIP_PELAKSANA);
        setVal('metaRequirements', d.settings.PERSYARATAN_PENYEDIA);
    }
    _templates = Array.isArray(d.templates) ? d.templates : [];
    const card = document.getElementById('savedPaketCard');
    const list = document.getElementById('savedPaketList');
    if (Array.isArray(d.paket) && d.paket.length) {
        card.classList.remove('hidden');
        list.innerHTML = d.paket.map(p => `
            <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <div><div class="font-bold text-slate-800">${escapeHtml(p.judul)}</div><div class="text-slate-500">${p.itemCount} barang &bull; ${formatRupiah(p.totalAnggaran)}</div></div>
                <span class="text-[10px] font-mono text-slate-400">${escapeHtml(p.tanggalDok || '')}</span>
            </div>`).join('');
    }
}

async function saveCurrentPaketToCloud() {
    if (!getGasUrl()) return showToast('Hubungkan URL GAS di menu Server terlebih dahulu.', 'warning');
    const d = buildDocumentData();
    const res = await api('savePaket', {
        judul: `${d.schoolName} (${d.selected.length} barang)`,
        namaSekolah: d.schoolName, alamatSekolah: d.schoolAddress,
        kotaTtd: d.city, tanggalDok: document.getElementById('metaDocDate').value,
        pelaksana: d.executorName, nip: d.executorNip,
        kategori: d.category, lokasiSerah: d.deliveryLoc,
        persyaratan: document.getElementById('metaRequirements').value,
        store1: { name: d.store1Name, delivery: d.store1Delivery, address: d.store1Address },
        store2: { name: d.store2Name, delivery: d.store2Delivery, address: d.store2Address },
        items: d.selected.map(i => ({ name: i.name, volume: i.volume, unit: i.unit, price: i.price, price1: i.price1, price2: i.price2, spec: i.spec })),
        totalAnggaran: d.totalBudget
    });
    if (res.success) { showToast(`Tersimpan ke cloud (${res.ms || 0} ms)!`, 'success'); loadCloudBootstrap(true); }
    else showToast(res.message || 'Gagal menyimpan.', 'error');
}

function openSettingsModal() {
    document.getElementById('cfgGasUrlInput').value = getGasUrl();
    document.getElementById('settingsModal').classList.remove('hidden');
    if (_authToken) refreshSecretStatus();
}
function closeSettingsModal() { document.getElementById('settingsModal').classList.add('hidden'); }
function saveLocalGasUrl() {
    const u = document.getElementById('cfgGasUrlInput').value.trim();
    localStorage.setItem(LS_PREFIX + 'gas_url', u);
    showToast(u ? 'URL GAS disimpan lokal.' : 'Override URL GAS dihapus.', 'success');
    loadCloudBootstrap(true);
}

async function doAdminLogin() {
    const res = await api('auth.loginDarurat', {
        username: document.getElementById('admUser').value.trim(),
        password: document.getElementById('admPass').value
    });
    if (res.success && res.data?.token) {
        _authToken = res.data.token;
        sessionStorage.setItem(LS_PREFIX + 'token', _authToken);
        document.getElementById('authStatusBox').innerHTML = `<span class="text-emerald-700 font-bold">✓ Login sebagai ${escapeHtml(res.data.user.nama)}</span>`;
        refreshSecretStatus();
    } else {
        showToast(res.message || 'Login gagal.', 'error');
    }
}

async function refreshSecretStatus() {
    const res = await api('getRahasiaStatus');
    if (!res.success || !res.data) return;
    document.getElementById('secretStatusBox').classList.remove('hidden');
    document.getElementById('secretStatusList').innerHTML = Object.keys(res.data).map(k =>
        `<div>${escapeHtml(k)}: <b>${res.data[k].ada ? escapeHtml(res.data[k].samar) : '<span class="text-slate-400">(kosong)</span>'}</b></div>`
    ).join('');
}

function openDocEngineModal() {
    const sel = document.getElementById('deTemplateSelect');
    document.getElementById('deRenderResult').classList.add('hidden');
    sel.innerHTML = _templates.length
        ? _templates.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.nama)} (v${t.versi || 1})</option>`).join('')
        : `<option value="">Belum ada template Google Docs terdaftar di sheet DE_Template</option>`;
    document.getElementById('docEngineModal').classList.remove('hidden');
}
function closeDocEngineModal() { document.getElementById('docEngineModal').classList.add('hidden'); }

async function renderViaDocEngine() {
    const tplId = document.getElementById('deTemplateSelect').value;
    if (!tplId) return showToast('Tambahkan template Google Docs di DE_Template terlebih dahulu.', 'warning');
    const btn = document.getElementById('btnDeRender');
    btn.disabled = true; btn.textContent = 'Memproses...';
    const d = buildDocumentData();
    const res = await api('de.renderDokumen', {
        templateId: tplId,
        namaFile: `Perbandingan_${d.schoolName}`,
        isian: {
            NAMA_SEKOLAH: d.schoolName,
            ALAMAT_SEKOLAH: d.schoolAddress,
            DAFTAR_BARANG: d.selected.map(i => `${i.name}, ${i.volume} ${i.unit}`).join('\n'),
            ALOKASI_ANGGARAN: d.totalBudget,
            TOKO_1: d.store1Name,
            TOKO_2: d.store2Name,
            PELAKSANA: d.executorName,
            NIP: d.executorNip
        }
    });
    btn.disabled = false; btn.textContent = 'Terbitkan Dokumen';
    if (res.success && res.data) {
        const box = document.getElementById('deRenderResult');
        box.classList.remove('hidden');
        box.innerHTML = `<div><b>✓ Terbit!</b> Nomor: <code>${escapeHtml(res.data.nomor)}</code></div>
            <div>Kode Verifikasi HMAC: <code>${escapeHtml(res.data.kodeVerifikasi)}</code></div>
            <div class="pt-1 flex gap-3"><a href="${res.data.pdfUrl}" target="_blank" class="text-indigo-700 font-bold underline">Buka PDF ↗</a><a href="${res.data.docsUrl}" target="_blank" class="text-blue-700 font-bold underline">Buka Docs ↗</a></div>`;
    } else showToast(res.message || 'Gagal menerbitkan dokumen.', 'error');
}

// Drag & Drop PDF
(function initDropzone() {
    const dz = document.getElementById('pdfDropzone');
    const fi = document.getElementById('rkasFileInput');
    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('border-indigo-500', 'bg-indigo-50/40'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('border-indigo-500', 'bg-indigo-50/40'));
    dz.addEventListener('drop', e => {
        e.preventDefault();
        dz.classList.remove('border-indigo-500', 'bg-indigo-50/40');
        if (e.dataTransfer.files?.[0]?.type === 'application/pdf') {
            fi.files = e.dataTransfer.files;
            handlePdfUpload({ target: fi });
        } else showToast('Harap seret file PDF (.pdf).', 'warning');
    });
})();

window.addEventListener('DOMContentLoaded', () => {
    goToStep(1);
    loadCloudBootstrap(false);
});
