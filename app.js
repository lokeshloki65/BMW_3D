// ==================== BMW INDIA 3D FLAGSHIP SHOWROOM (60FPS LERP SCRUBBING ENGINE) ====================
// Developed by Innovation Hacks (Lokesh) — https://innovationhacks.in
const { models, individualColors } = window.BMW_DATA;
const manifest = window.BMW_FRAME_MANIFEST || { showroom: [], orbit: [], anatomy: [], cockpit: [], parade: [] };

let activeCategory = 'all';
let activeModelId = 'm5';
let orbitMode = true;       // Default live 360° real turntable for BMW M5!
let orbitProgress = 0.08;
let isDraggingOrbit = false;
let dragStartX = 0;

let cfgColor = individualColors[0];
let cfgWheel = { key: 'black', name: '20"/21" Jet Black Double-Spoke', delta: 0 };
let cfgCaliper = { key: 'gold', name: 'Gold Carbon-Ceramic', delta: 850000 };

// Preloaded Frame Banks (All 640 real zero-watermark Alpine White frames!)
const banks = { showroom: [], orbit: [], anatomy: [], cockpit: [], parade: [] };

// Smooth inertia-lerped progress values for butter-smooth 60fps mouse-wheel & trackpad scrolling!
const smoothP = { showroom: 0, anatomy: 0, cockpit: 0, parade: 0 };

function loadImg(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function initFrameBanks() {
  const preloader = document.getElementById('preloader');
  const preFill = document.getElementById('preloader-fill');

  banks.showroom.length = (manifest.showroom || []).length;
  banks.orbit.length = (manifest.orbit || []).length;
  banks.anatomy.length = (manifest.anatomy || []).length;
  banks.cockpit.length = (manifest.cockpit || []).length;
  banks.parade.length = (manifest.parade || []).length;

  // If isolating a specific scroll chapter, load its exact target frame FIRST for zero-latency paint
  const secBankMap = { showroom: 'showroom', 'studio-lineup': 'orbit', anatomy: 'anatomy', cockpit: 'cockpit', parade: 'parade' };
  const prioKey = qSec && secBankMap[qSec];
  if (prioKey && manifest[prioKey] && manifest[prioKey].length) {
    const pVal = prioKey === 'orbit' ? orbitProgress : (forcedP !== null ? forcedP : 0);
    const exactIdx = Math.min(manifest[prioKey].length - 1, Math.max(0, Math.round(pVal * (manifest[prioKey].length - 1))));
    const im = await loadImg(`./assets/frames/${manifest[prioKey][exactIdx]}`);
    if (im) banks[prioKey][exactIdx] = im;
    renderAllOnce();
    return;
  }

  // 1. Prioritize opening keyframes across ALL chapters so first paint + nav jumps are instant (< 0.4s!)
  const bootTasks = [];
  const addBoot = (key, stride) => {
    const files = manifest[key] || [];
    files.forEach((f, i) => {
      if (i % stride === 0) bootTasks.push({ key, i, f });
    });
  };
  addBoot('showroom', 6);
  addBoot('orbit', 5);
  addBoot('anatomy', 22);
  addBoot('cockpit', 16);
  addBoot('parade', 16);

  let loadedBoot = 0;
  const totalBoot = Math.max(1, bootTasks.length);
  await Promise.all(
    bootTasks.map(({ key, i, f }) =>
      loadImg(`./assets/frames/${f}`).then((im) => {
        if (im) banks[key][i] = im;
        loadedBoot++;
        if (preFill) preFill.style.width = `${Math.min(100, Math.round((loadedBoot / totalBoot) * 100))}%`;
      })
    )
  );

  if (preloader) preloader.classList.add('done');
  renderAllOnce();

  // 2. Stream remaining frames in smart stride order (every 3rd -> remaining) in background at high concurrency
  const loadRemaining = async (files, target, skipMod) => {
    if (!files || !files.length) return;
    const order = [];
    for (let i = 0; i < files.length; i += 3) if (!target[i]) order.push(i);
    for (let i = 0; i < files.length; i++) if (!target[i] && i % 3 !== 0) order.push(i);
    let cursor = 0;
    const worker = async () => {
      while (cursor < order.length) {
        const idx = order[cursor++];
        if (target[idx]) continue;
        const im = await loadImg(`./assets/frames/${files[idx]}`);
        if (im) target[idx] = im;
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
  };

  // Preload 6 Individual paint photos + all 9 photorealistic forged wheel/caliper overlays silently
  individualColors.forEach((c) => loadImg(c.image));
  ['black', 'bronze', 'silver'].forEach((w) =>
    ['gold', 'red', 'blue'].forEach((c) => loadImg(`./assets/images/wheels/w_${w}_c_${c}.png`))
  );

  await loadRemaining(manifest.showroom, banks.showroom);
  await loadRemaining(manifest.orbit, banks.orbit);
  await Promise.all([
    loadRemaining(manifest.anatomy, banks.anatomy),
    loadRemaining(manifest.cockpit, banks.cockpit),
    loadRemaining(manifest.parade, banks.parade)
  ]);
  renderAllOnce();
}

function pickNearest(arr, p) {
  if (!arr || !arr.length) return null;
  const target = Math.min(arr.length - 1, Math.max(0, Math.round(p * (arr.length - 1))));
  if (arr[target]) return arr[target];
  for (let d = 1; d < 18; d++) {
    if (arr[target - d]) return arr[target - d];
    if (arr[target + d]) return arr[target + d];
  }
  return null;
}

function drawCover(canvas, ctx, img, zoom = 1.03) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, w, h);
  if (!img || !img.naturalWidth) return;
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

// ==================== SCROLL-DRIVEN CANVAS RENDERERS ====================
const showroomCanvas = document.getElementById('showroom-canvas');
const sCtx = showroomCanvas.getContext('2d');
const anatomyCanvas = document.getElementById('anatomy-canvas');
const aCtx = anatomyCanvas.getContext('2d');
const cockpitCanvas = document.getElementById('cockpit-canvas');
const ckCtx = cockpitCanvas.getContext('2d');
const paradeCanvas = document.getElementById('parade-canvas');
const prCtx = paradeCanvas.getContext('2d');
const orbitCanvas = document.getElementById('orbit-canvas');
const oCtx = orbitCanvas.getContext('2d');

const introHeroCopy = document.getElementById('intro-hero-copy');
const showroomInsideCopy = document.getElementById('showroom-inside-copy');
const scrollCue = document.getElementById('scroll-cue');
const calloutPins = document.querySelectorAll('.callout-pin');
const copyExplode = document.getElementById('anatomy-copy-explode');
const copyOled = document.getElementById('anatomy-copy-oled');

function renderShowroom(p) {
  drawCover(showroomCanvas, sCtx, pickNearest(banks.showroom, p), 1.03);
  introHeroCopy.classList.toggle('hidden-copy', p > 0.26);
  showroomInsideCopy.classList.toggle('hidden-copy', p < 0.54);
  if (scrollCue) scrollCue.style.opacity = p > 0.06 ? '0' : '1';
}

function renderAnatomy(p) {
  drawCover(anatomyCanvas, aCtx, pickNearest(banks.anatomy, p), 1.03);
  calloutPins.forEach((pin) => {
    const min = Number(pin.dataset.min || 0.22);
    const max = Number(pin.dataset.max || 0.62);
    pin.classList.toggle('visible', p >= min && p <= max);
  });
  if (copyExplode && copyOled) {
    copyExplode.classList.toggle('hidden-copy', p > 0.64);
    copyOled.classList.toggle('hidden-copy', p < 0.72);
  }
}

function renderCockpit(p) {
  drawCover(cockpitCanvas, ckCtx, pickNearest(banks.cockpit, p), 1.03);
}

function renderParade(p) {
  drawCover(paradeCanvas, prCtx, pickNearest(banks.parade, p), 1.03);
}

const orbitArcActive = document.getElementById('orbit-arc-active');
const orbitArcDot = document.getElementById('orbit-arc-dot');
const orbitDegReadout = document.getElementById('orbit-deg-readout');

function updateOrbitHud(p) {
  const t = ((p % 1) + 1) % 1;
  const deg = Math.round(t * 360) % 360;
  if (orbitDegReadout) orbitDegReadout.textContent = `${String(deg).padStart(3, '0')}°`;
  if (orbitArcActive) {
    const len = 334;
    orbitArcActive.style.strokeDashoffset = String((1 - Math.max(0.04, t)) * len);
  }
  if (orbitArcDot) {
    // Point on quadratic Bezier M 16 14 Q 180 34 344 14
    const omt = 1 - t;
    const x = omt * omt * 16 + 2 * omt * t * 180 + t * t * 344;
    const y = omt * omt * 14 + 2 * omt * t * 34 + t * t * 14;
    orbitArcDot.setAttribute('cx', x.toFixed(1));
    orbitArcDot.setAttribute('cy', y.toFixed(1));
  }
}

function renderOrbit() {
  updateOrbitHud(orbitProgress);
  const img = pickNearest(banks.orbit, orbitProgress);
  if (!img) return;
  const w = orbitCanvas.width;
  const h = orbitCanvas.height;
  oCtx.fillStyle = '#030406';
  oCtx.fillRect(0, 0, w, h);
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight) * 1.04;
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  oCtx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

// ==================== CHAPTER 2: 360° TURNTABLE + ALL 11 BMW MODELS ====================
const modelTabsEl = document.getElementById('model-tabs');
const studioCarImg = document.getElementById('studio-car-img');
const studioStage = document.getElementById('studio-stage');
const orbitModeRow = document.getElementById('orbit-mode-row');
const orbitDragLabel = document.getElementById('orbit-drag-label');
const btnMode360 = document.getElementById('btn-mode-360');
const btnModePhoto = document.getElementById('btn-mode-photo');

function getFilteredModels() {
  return activeCategory === 'all' ? models : models.filter((m) => m.category === activeCategory);
}

function renderModelTabs() {
  const list = getFilteredModels();
  if (!list.some((m) => m.id === activeModelId)) activeModelId = list[0].id;
  modelTabsEl.innerHTML = list
    .map((m) => `<button class="model-tab ${m.id === activeModelId ? 'active' : ''}" data-id="${m.id}">${m.shortName}</button>`)
    .join('');
  modelTabsEl.querySelectorAll('.model-tab').forEach((btn) =>
    btn.addEventListener('click', () => selectModel(btn.dataset.id))
  );
}

function syncStageMode(m) {
  const show360 = Boolean(m.hasOrbit) && orbitMode && banks.orbit.length > 0;
  orbitCanvas.classList.toggle('hidden', !show360);
  studioCarImg.classList.toggle('hidden', show360);
  orbitModeRow.classList.toggle('hidden', !m.hasOrbit);
  orbitDragLabel.classList.toggle('hidden', !show360);
  btnMode360.classList.toggle('active', orbitMode);
  btnModePhoto.classList.toggle('active', !orbitMode);
  if (show360) renderOrbit();
}

function selectModel(id) {
  const m = models.find((x) => x.id === id) || models[0];
  activeModelId = m.id;
  const fullIdx = models.findIndex((x) => x.id === m.id);

  modelTabsEl.querySelectorAll('.model-tab').forEach((b) => b.classList.toggle('active', b.dataset.id === m.id));
  document.getElementById('m-badge').textContent = m.badge;
  document.getElementById('m-name').textContent = m.name;
  document.getElementById('m-price').textContent = m.priceDisplay;
  document.getElementById('m-summary').textContent = m.summary;
  document.getElementById('m-hp').textContent = m.hp;
  document.getElementById('m-hp-sub').textContent = m.hpSub;
  document.getElementById('t-engine').textContent = m.engine;
  document.getElementById('t-torque').textContent = m.torque;
  document.getElementById('t-accel').textContent = m.zeroToHundred;
  document.getElementById('t-trans').textContent = m.transmission;
  document.getElementById('t-top').textContent = m.topSpeed;
  const curEl = document.getElementById('model-counter-cur');
  const totEl = document.getElementById('model-counter-tot');
  if (curEl) curEl.textContent = String(fullIdx + 1).padStart(2, '0');
  if (totEl) totEl.textContent = String(models.length).padStart(2, '0');
  renderDialTicks(m.id);

  document.getElementById('m-highlights').innerHTML = m.highlights
    .map(([title, desc]) => `<div class="hl-item"><h3>${title}</h3><p>${desc}</p></div>`)
    .join('');

  if (studioCarImg.getAttribute('src') !== m.image) {
    studioCarImg.classList.add('switching');
    setTimeout(() => {
      studioCarImg.src = m.image;
      studioCarImg.alt = m.name;
      studioCarImg.onload = () => studioCarImg.classList.remove('switching');
      setTimeout(() => studioCarImg.classList.remove('switching'), 160);
    }, 100);
  }
  syncStageMode(m);
}

btnMode360.addEventListener('click', () => { orbitMode = true; syncStageMode(models.find((x) => x.id === activeModelId)); });
btnModePhoto.addEventListener('click', () => { orbitMode = false; syncStageMode(models.find((x) => x.id === activeModelId)); });

// Interactive Drag-to-Rotate 360° Turntable + 3D Mouse Tilt on Stills
studioStage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  isDraggingOrbit = true;
  dragStartX = e.clientX;
});
window.addEventListener('pointerup', () => { isDraggingOrbit = false; });
studioStage.addEventListener('pointermove', (e) => {
  const m = models.find((x) => x.id === activeModelId);
  if (isDraggingOrbit && m && m.hasOrbit && orbitMode) {
    const dx = e.clientX - dragStartX;
    dragStartX = e.clientX;
    orbitProgress = (orbitProgress + dx * 0.0024 + 1) % 1;
    renderOrbit();
  } else if (!orbitMode || !(m && m.hasOrbit)) {
    const r = studioStage.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    studioCarImg.style.transform = `scale(1.03) rotateY(${nx * 5}deg) rotateX(${-ny * 3}deg)`;
  }
});
studioStage.addEventListener('pointerleave', () => {
  studioCarImg.style.transform = 'scale(1) rotateY(0deg) rotateX(0deg)';
});

document.querySelectorAll('#cat-filters .cat-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    document.querySelectorAll('#cat-filters .cat-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeCategory = btn.dataset.cat;
    renderModelTabs();
    selectModel(activeModelId);
  })
);
function stepModel(dir) {
  const list = getFilteredModels();
  const i = list.findIndex((m) => m.id === activeModelId);
  selectModel(list[(i + dir + list.length) % list.length].id);
}
document.getElementById('btn-prev-model').addEventListener('click', () => stepModel(-1));
document.getElementById('btn-next-model').addEventListener('click', () => stepModel(1));

const dialTicksEl = document.getElementById('dial-ticks');
function renderDialTicks(activeId) {
  if (!dialTicksEl) return;
  if (!dialTicksEl.children.length) {
    dialTicksEl.innerHTML = models
      .map((m) => `<button class="dial-tick" data-id="${m.id}" title="${m.shortName}" aria-label="${m.shortName}"></button>`)
      .join('');
    dialTicksEl.querySelectorAll('.dial-tick').forEach((btn) =>
      btn.addEventListener('click', () => {
        activeCategory = 'all';
        document.querySelectorAll('#cat-filters .cat-btn').forEach((b) => b.classList.toggle('active', b.dataset.cat === 'all'));
        renderModelTabs();
        selectModel(btn.dataset.id);
      })
    );
  }
  dialTicksEl.querySelectorAll('.dial-tick').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.id === activeId)
  );
}

// ==================== CHAPTER 3: INDIVIDUAL PAINT STUDIO (54 REAL WHEEL + CALIPER + PAINT COMBOS) ====================
const paintSwatchesEl = document.getElementById('paint-swatches');
const cfgImgBase = document.getElementById('cfg-img-base');
const cfgImgFade = document.getElementById('cfg-img-fade');
const cfgWheelLayer = document.getElementById('cfg-wheel-layer');
const wheelGleam = document.getElementById('wheel-gleam');
const buildScanBeam = document.getElementById('build-scan-beam');
const buildDossier = document.getElementById('build-dossier');
const dossierCanvas = document.getElementById('dossier-canvas');

function formatINR(num) {
  return '₹' + num.toLocaleString('en-IN');
}

function triggerWheelGleam() {
  if (!wheelGleam) return;
  wheelGleam.classList.remove('flash');
  void wheelGleam.offsetWidth;
  wheelGleam.classList.add('flash');
}

let wheelReqSeq = 0;
function syncWheelLayer(animate = true) {
  if (!cfgWheelLayer) return;
  const src = `./assets/images/wheels/w_${cfgWheel.key}_c_${cfgCaliper.key}.png`;
  if (cfgWheelLayer.getAttribute('src') === src) return;
  const mySeq = ++wheelReqSeq;
  if (animate) cfgWheelLayer.classList.add('swap');
  const nextIm = new Image();
  nextIm.onload = () => {
    if (mySeq !== wheelReqSeq) return;
    cfgWheelLayer.src = src;
    cfgWheelLayer.classList.remove('swap');
    if (animate) triggerWheelGleam();
  };
  nextIm.src = src;
}

function renderSwatches() {
  paintSwatchesEl.innerHTML = individualColors
    .map((c, idx) => `<button class="swatch ${idx === 0 ? 'active' : ''}" data-id="${c.id}" style="background:${c.hex}" title="${c.name}" aria-label="${c.name}"></button>`)
    .join('');
  paintSwatchesEl.querySelectorAll('.swatch').forEach((sw) =>
    sw.addEventListener('click', () => {
      paintSwatchesEl.querySelectorAll('.swatch').forEach((x) => x.classList.remove('active'));
      sw.classList.add('active');
      const next = individualColors.find((c) => c.id === sw.dataset.id);
      if (next && next.id !== cfgColor.id) {
        cfgColor = next;
        cfgImgFade.src = cfgColor.image;
        cfgImgFade.onload = () => {
          cfgImgFade.classList.add('show');
          setTimeout(() => {
            cfgImgBase.src = cfgColor.image;
            cfgImgFade.classList.remove('show');
          }, 420);
        };
      }
      refreshConfigurator();
    })
  );
}

function refreshConfigurator() {
  const total = 21200000 + cfgColor.delta + cfgWheel.delta + cfgCaliper.delta;
  document.getElementById('cfg-price').textContent = formatINR(total);
  document.getElementById('lbl-paint').textContent = cfgColor.name;
  document.getElementById('cfg-active-finish').textContent = cfgColor.name;
  document.getElementById('lbl-wheel').textContent = cfgWheel.name;
  document.getElementById('lbl-caliper').textContent = cfgCaliper.name;
  document.getElementById('config-left-bg').style.background = `linear-gradient(155deg, ${cfgColor.studioBg}, #040507)`;
  document.getElementById('cfg-summary-text').textContent = `BMW M5 (G90) · ${cfgColor.name} · ${cfgWheel.name} · ${cfgCaliper.name}`;
  syncWheelLayer(true);
}

document.querySelectorAll('#wheel-opts .opt-btn').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('#wheel-opts .opt-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    cfgWheel = { key: b.dataset.key, name: b.dataset.name, delta: Number(b.dataset.delta) };
    refreshConfigurator();
  })
);
document.querySelectorAll('#caliper-opts .opt-btn').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('#caliper-opts .opt-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    cfgCaliper = { key: b.dataset.key, name: b.dataset.name, delta: Number(b.dataset.delta) };
    refreshConfigurator();
  })
);

async function renderDossierCanvas() {
  if (!dossierCanvas) return;
  const ctx = dossierCanvas.getContext('2d');
  const base = await loadImg(cfgColor.image);
  const wheel = await loadImg(`./assets/images/wheels/w_${cfgWheel.key}_c_${cfgCaliper.key}.png`);
  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, dossierCanvas.width, dossierCanvas.height);
  if (base) ctx.drawImage(base, 0, 0, dossierCanvas.width, dossierCanvas.height);
  if (wheel) ctx.drawImage(wheel, 0, 0, dossierCanvas.width, dossierCanvas.height);
  // Subtle watermarked spec bar strictly at bottom for exported PNG card
  const grad = ctx.createLinearGradient(0, dossierCanvas.height - 130, 0, dossierCanvas.height);
  grad.addColorStop(0, 'rgba(4,5,7,0)');
  grad.addColorStop(1, 'rgba(4,5,7,0.88)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, dossierCanvas.height - 130, dossierCanvas.width, 130);
  ctx.fillStyle = '#009ada';
  ctx.font = '700 13px Inter, sans-serif';
  ctx.fillText('BMW INDIVIDUAL COMMISSION · INNOVATION HACKS (LOKESH)', 36, dossierCanvas.height - 60);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 26px Syne, Inter, sans-serif';
  const total = 21200000 + cfgColor.delta + cfgWheel.delta + cfgCaliper.delta;
  ctx.fillText(`BMW M5 (G90) · ${cfgColor.name} · ${formatINR(total)}`, 36, dossierCanvas.height - 28);
}

async function openBuildDossier() {
  const total = 21200000 + cfgColor.delta + cfgWheel.delta + cfgCaliper.delta;
  const codeSeed = (cfgColor.id.slice(0, 2) + cfgWheel.key.slice(0, 2) + cfgCaliper.key.slice(0, 2)).toUpperCase();
  document.getElementById('dossier-code').textContent = `BMW-IND-G90-${codeSeed}727`;
  document.getElementById('dos-paint').textContent = cfgColor.name;
  document.getElementById('dos-wheel').textContent = cfgWheel.name;
  document.getElementById('dos-caliper').textContent = cfgCaliper.name;
  document.getElementById('dos-price').textContent = formatINR(total);
  await renderDossierCanvas();
  buildDossier.classList.add('open');
  buildDossier.setAttribute('aria-hidden', 'false');
}

function closeBuildDossier() {
  buildDossier?.classList.remove('open');
  buildDossier?.setAttribute('aria-hidden', 'true');
}

document.getElementById('btn-reserve').addEventListener('click', () => {
  const btn = document.getElementById('btn-reserve');
  const txt = btn.querySelector('.reserve-text');
  btn.classList.add('locked');
  if (txt) txt.textContent = 'Scanning Build...';
  if (buildScanBeam) {
    buildScanBeam.classList.remove('scanning');
    void buildScanBeam.offsetWidth;
    buildScanBeam.classList.add('scanning');
  }
  setTimeout(() => {
    if (txt) txt.textContent = 'Build Locked ✓';
    openBuildDossier();
    setTimeout(() => {
      btn.classList.remove('locked');
      if (txt) txt.textContent = 'Save Build →';
    }, 1800);
  }, 820);
});

document.getElementById('dossier-close')?.addEventListener('click', closeBuildDossier);
document.getElementById('btn-continue-tour')?.addEventListener('click', closeBuildDossier);
buildDossier?.addEventListener('click', (e) => { if (e.target === buildDossier) closeBuildDossier(); });
document.getElementById('btn-download-spec')?.addEventListener('click', () => {
  if (!dossierCanvas) return;
  const a = document.createElement('a');
  a.download = `BMW_M5_G90_${cfgColor.id}_${cfgWheel.key}_${cfgCaliper.key}.png`;
  a.href = dossierCanvas.toDataURL('image/png');
  a.click();
});

// ==================== CHAPTER 7: COLORFUL 16-CAR COMMERCIAL RUNWAY SHOWCASE ====================
// Mixes all 6 BMW Individual colors (Green, Red, Blue, Grey, Black Sapphire, Alpine White) + All 11 BMW Series!
// Exact Choreography: Enter from Right -> Hero Pause on Center Circular Podium -> Climb Up-Left & vanish ONLY at top-left screen edge!
const m5Base = models.find((x) => x.id === 'm5') || models[0];
const byId = (id) => models.find((x) => x.id === id) || m5Base;

const showcaseFleet = [
  { modelId: 'm5',    name: 'BMW M5 Sedan (G90)',        short: 'M5 White',  finish: 'Alpine White Metallic',    swatch: '#edf1f7', accent: '#009ada', glow: 'rgba(0,154,218,0.24)',   cutout: './assets/images/cutouts/m5_alpine_white.png',     price: m5Base.priceDisplay, hp: m5Base.hp, torque: m5Base.torque, accel: m5Base.zeroToHundred },
  { modelId: 'm5',    name: 'BMW M5 Individual',         short: 'M5 Green',  finish: 'Isle of Man Green',        swatch: '#166844', accent: '#22c55e', glow: 'rgba(22,163,74,0.28)',   cutout: './assets/images/cutouts/m5_isle_of_man_green.png', price: '₹2.14 Crore',       hp: m5Base.hp, torque: m5Base.torque, accel: m5Base.zeroToHundred },
  { modelId: 'm4',    name: byId('m4').name,             short: 'M4 Comp',   finish: 'Alpine White · M Series',  swatch: '#e8eef5', accent: '#009ada', glow: 'rgba(0,154,218,0.22)',   cutout: './assets/images/cutouts/m4_white.png',            price: byId('m4').priceDisplay, hp: byId('m4').hp, torque: byId('m4').torque, accel: byId('m4').zeroToHundred },
  { modelId: 'm5',    name: 'BMW M5 Individual',         short: 'M5 Red',    finish: 'Toronto Red Metallic',     swatch: '#c41621', accent: '#ef4444', glow: 'rgba(231,34,46,0.30)',   cutout: './assets/images/cutouts/m5_toronto_red.png',      price: '₹2.14 Crore',       hp: m5Base.hp, torque: m5Base.torque, accel: m5Base.zeroToHundred },
  { modelId: 'xm',    name: byId('xm').name,             short: 'BMW XM',    finish: 'Alpine White & Gold Trim', swatch: '#d9a42e', accent: '#eab308', glow: 'rgba(217,164,46,0.26)',  cutout: './assets/images/cutouts/xm_white.png',            price: byId('xm').priceDisplay, hp: byId('xm').hp, torque: byId('xm').torque, accel: byId('xm').zeroToHundred },
  { modelId: 'm5',    name: 'BMW M5 Individual',         short: 'M5 Blue',   finish: 'Marina Bay Blue Metallic', swatch: '#1449a8', accent: '#3b82f6', glow: 'rgba(28,105,212,0.32)',  cutout: './assets/images/cutouts/m5_marina_bay_blue.png',  price: '₹2.14 Crore',       hp: m5Base.hp, torque: m5Base.torque, accel: m5Base.zeroToHundred },
  { modelId: 'm8',    name: byId('m8').name,             short: 'M8 Comp',   finish: 'Alpine White · Flagship',  swatch: '#e8eef5', accent: '#009ada', glow: 'rgba(0,154,218,0.22)',   cutout: './assets/images/cutouts/m8_white.png',            price: byId('m8').priceDisplay, hp: byId('m8').hp, torque: byId('m8').torque, accel: byId('m8').zeroToHundred },
  { modelId: 'm5',    name: 'BMW M5 Individual',         short: 'M5 Grey',   finish: 'Frozen Deep Grey Matte',   swatch: '#5e6673', accent: '#94a3b8', glow: 'rgba(148,163,184,0.24)', cutout: './assets/images/cutouts/m5_frozen_deep_grey.png', price: '₹2.16 Crore',       hp: m5Base.hp, torque: m5Base.torque, accel: m5Base.zeroToHundred },
  { modelId: 'm2',    name: byId('m2').name,             short: 'M2 Coupe',  finish: 'Alpine White · Rear-Drive',swatch: '#e8eef5', accent: '#e7222e', glow: 'rgba(231,34,46,0.20)',   cutout: './assets/images/cutouts/m2_white.png',            price: byId('m2').priceDisplay, hp: byId('m2').hp, torque: byId('m2').torque, accel: byId('m2').zeroToHundred },
  { modelId: 'm5',    name: 'BMW M5 Individual',         short: 'M5 Black',  finish: 'Black Sapphire Metallic',  swatch: '#1c2028', accent: '#60a5fa', glow: 'rgba(96,165,250,0.24)',  cutout: './assets/images/cutouts/m5_black_sapphire.png',   price: '₹2.14 Crore',       hp: m5Base.hp, torque: m5Base.torque, accel: m5Base.zeroToHundred },
  { modelId: 'm3',    name: byId('m3').name,             short: 'M3 Comp',   finish: 'Alpine White · Track Icon',swatch: '#e8eef5', accent: '#009ada', glow: 'rgba(0,154,218,0.22)',   cutout: './assets/images/cutouts/m3_white.png',            price: byId('m3').priceDisplay, hp: byId('m3').hp, torque: byId('m3').torque, accel: byId('m3').zeroToHundred },
  { modelId: 'z4',    name: byId('z4').name,             short: 'Z4 M40i',   finish: 'Alpine White Roadster',    swatch: '#e8eef5', accent: '#e7222e', glow: 'rgba(231,34,46,0.22)',   cutout: './assets/images/cutouts/z4_white.png',            price: byId('z4').priceDisplay, hp: byId('z4').hp, torque: byId('z4').torque, accel: byId('z4').zeroToHundred },
  { modelId: 'i7',    name: byId('i7').name,             short: 'i7 M70',    finish: 'Alpine White Electric',    swatch: '#38bdf8', accent: '#38bdf8', glow: 'rgba(56,189,248,0.26)',  cutout: './assets/images/cutouts/i7_white.png',            price: byId('i7').priceDisplay, hp: byId('i7').hp, torque: byId('i7').torque, accel: byId('i7').zeroToHundred },
  { modelId: 'x7',    name: byId('x7').name,             short: 'BMW X7',    finish: 'Alpine White Luxury SUV',  swatch: '#e8eef5', accent: '#94a3b8', glow: 'rgba(148,163,184,0.22)', cutout: './assets/images/cutouts/x7_white.png',            price: byId('x7').priceDisplay, hp: byId('x7').hp, torque: byId('x7').torque, accel: byId('x7').zeroToHundred },
  { modelId: 'm340i', name: byId('m340i').name,          short: 'M340i',     finish: 'Alpine White · Inline-6',  swatch: '#e8eef5', accent: '#1c69d4', glow: 'rgba(28,105,212,0.24)',  cutout: './assets/images/cutouts/m340i_white.png',         price: byId('m340i').priceDisplay, hp: byId('m340i').hp, torque: byId('m340i').torque, accel: byId('m340i').zeroToHundred },
  { modelId: 's5',    name: byId('s5').name,             short: '530Li LWB', finish: 'Alpine White Executive',   swatch: '#e8eef5', accent: '#94a3b8', glow: 'rgba(148,163,184,0.20)', cutout: './assets/images/cutouts/series5_white.png',       price: byId('s5').priceDisplay, hp: byId('s5').hp, torque: byId('s5').torque, accel: byId('s5').zeroToHundred }
];

const ovalStage = document.getElementById('oval-stage');
const ovalCarsLayer = document.getElementById('oval-cars-layer');
const ovalStripEl = document.getElementById('oval-progress-strip');
const podiumGlowEl = document.getElementById('podium-ambient-glow');
const podiumRingEl = document.getElementById('podium-ring-accent');
const ovalNodes = [];

let ovalAngle = 0;            // continuous index [0..showcaseFleet.length)
let ovalStepBase = 0;         // current integer showcase slot
let ovalStepPhase = 0;        // 0..CYCLE_S timer for dwell-then-crisp-step commercial motion
const DWELL_S = 2.05;         // hero stop time on the center circular podium
const GLIDE_S = 1.35;         // crisp one-step glide: Right -> Center -> Climb Out Top-Left!
let ovalTarget = null;        // manual click snap target
let ovalPlaying = true;
let ovalHovering = false;
let ovalDragging = false;
let ovalDragX = 0;
let ovalActiveIdx = -1;

function easeInOutQuart(t) {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

function initOvalShowcase() {
  if (!ovalCarsLayer) return;
  ovalCarsLayer.innerHTML = showcaseFleet
    .map(
      (item, i) => `
      <button class="oval-car-node" data-idx="${i}" aria-label="${item.name} — ${item.finish}">
        <span class="oval-car-tag">${item.finish}</span>
        <img src="${item.cutout}" alt="${item.name} (${item.finish})" loading="eager" />
      </button>`
    )
    .join('');

  ovalCarsLayer.querySelectorAll('.oval-car-node').forEach((node, i) => {
    ovalNodes.push(node);
    node.addEventListener('click', () => {
      if (i === ovalActiveIdx) {
        jumpToStudioModel(showcaseFleet[i].modelId);
      } else {
        snapOvalTo(i);
      }
    });
  });

  if (ovalStripEl) {
    ovalStripEl.innerHTML = showcaseFleet
      .map((item, i) => `<button class="oval-dot-btn ${i === 0 ? 'active' : ''}" data-idx="${i}" style="color:${item.accent}"><i style="background:${item.swatch}"></i><span>${item.short}</span></button>`)
      .join('');
    ovalStripEl.querySelectorAll('.oval-dot-btn').forEach((btn, i) =>
      btn.addEventListener('click', () => snapOvalTo(i))
    );
  }
  layoutOvalCars();
}

function jumpToStudioModel(id) {
  activeCategory = 'all';
  document.querySelectorAll('#cat-filters .cat-btn').forEach((b) => b.classList.toggle('active', b.dataset.cat === 'all'));
  renderModelTabs();
  selectModel(id);
  document.getElementById('studio-lineup').scrollIntoView({ behavior: 'smooth' });
}

function snapOvalTo(idx) {
  const N = showcaseFleet.length;
  const cur = ((ovalAngle % N) + N) % N;
  let diff = idx - cur;
  if (diff > N / 2) diff -= N;
  if (diff < -N / 2) diff += N;
  ovalTarget = ovalAngle + diff;
  ovalStepPhase = 0;
}

function syncOvalSpotlight(idx) {
  if (idx === ovalActiveIdx) return;
  ovalActiveIdx = idx;
  const item = showcaseFleet[idx] || showcaseFleet[0];
  document.getElementById('oval-cat').textContent = `${item.finish.toUpperCase()} · ${String(idx + 1).padStart(2, '0')} / ${String(showcaseFleet.length).padStart(2, '0')}`;
  document.getElementById('oval-name').textContent = item.name;
  document.getElementById('oval-price').textContent = item.price;
  document.getElementById('oval-hp').textContent = item.hp;
  document.getElementById('oval-torque').textContent = item.torque;
  document.getElementById('oval-accel').textContent = item.accel;
  if (podiumGlowEl) {
    podiumGlowEl.style.background = `radial-gradient(ellipse at center, ${item.glow} 0%, rgba(10,14,22,0.06) 50%, transparent 74%)`;
  }
  if (podiumRingEl) podiumRingEl.setAttribute('stroke', item.accent);
  ovalStripEl?.querySelectorAll('.oval-dot-btn').forEach((b, i) => b.classList.toggle('active', i === idx));
}

function layoutOvalCars() {
  const N = showcaseFleet.length;
  if (!ovalStage || !ovalNodes.length) return;
  const stageW = ovalStage.clientWidth || window.innerWidth || 1440;
  const isMobile = stageW < 760;

  let closestIdx = 0;
  let bestDist = 999;

  for (let i = 0; i < N; i++) {
    // Signed shortest slot distance u from center podium:
    // u > 0  => incoming from RIGHT side (glides smoothly into center!)
    // u == 0 => HERO STOP dead-center on the circular podium!
    // u < 0  => CLIMBING UP & LEFT toward the top-left corner of the screen!
    let u = ((i - ovalAngle) % N + N) % N;
    if (u > N / 2) u -= N;

    if (Math.abs(u) < bestDist) {
      bestDist = Math.abs(u);
      closestIdx = i;
    }

    const node = ovalNodes[i];
    // Hide every car outside the single clean runway window — ZERO ghost cars on sides!
    if (u < -1.62 || u > 1.55) {
      node.style.opacity = '0';
      node.style.visibility = 'hidden';
      node.style.pointerEvents = 'none';
      continue;
    }
    node.style.visibility = 'visible';

    let x = 0;
    let y = 30;
    let scale = 1.02;
    let opacity = 1;
    let rot = 0;

    if (u >= 0) {
      // ENTERING FROM LOWER-RIGHT -> CENTER CIRCULAR PODIUM (Wide empty gap so cars NEVER touch!)
      const spacingRight = isMobile ? stageW * 0.92 : Math.max(590, stageW * 0.455);
      x = u * spacingRight;
      y = 30 + Math.pow(u, 1.15) * (isMobile ? 54 : 84);
      scale = 1.02 - u * 0.28;
      // Gently fade in from far right edge so incoming car glides cleanly into view
      opacity = u <= 0.72 ? 1 : Math.max(0, 1 - (u - 0.72) / 0.78);
      rot = -u * 2.2;
    } else {
      // CLIMBING UP & LEFT FROM CENTER PODIUM ALL THE WAY TO THE TOP-LEFT SCREEN CORNER!
      const k = -u; // 0 -> 1.62
      const spacingLeft = isMobile ? stageW * 0.88 : Math.max(560, stageW * 0.425);
      x = -k * spacingLeft;
      y = 30 - Math.pow(k, 1.06) * (isMobile ? 148 : 186);
      scale = Math.max(0.42, 1.02 - k * 0.36);
      rot = Math.min(7.5, k * 5.2); // subtle dynamic climb tilt toward top-left!
      // Stay 100% FULLY VISIBLE all the way up near the top-left corner, vanishing ONLY at the screen end!
      opacity = k <= 1.24 ? 1 : Math.max(0, 1 - (k - 1.24) / 0.34);
    }

    const isHero = Math.abs(u) < 0.16;
    const zIndex = Math.round(100 - Math.abs(u) * 35);
    const bright = isHero ? 1.04 : Math.max(0.74, 1 - Math.abs(u) * 0.14);

    node.style.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px), 0) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
    node.style.opacity = opacity.toFixed(3);
    node.style.zIndex = String(zIndex);
    node.style.filter = `brightness(${bright.toFixed(2)})`;
    node.style.pointerEvents = opacity > 0.25 ? 'auto' : 'none';
    node.classList.toggle('is-center', isHero);
  }
  syncOvalSpotlight(closestIdx);
}

ovalStage?.addEventListener('pointerenter', () => { ovalHovering = true; });
ovalStage?.addEventListener('pointerleave', () => { ovalHovering = false; });
ovalStage?.addEventListener('pointerdown', (e) => {
  ovalDragging = true;
  ovalTarget = null;
  ovalDragX = e.clientX;
});
window.addEventListener('pointerup', () => {
  if (ovalDragging) {
    ovalDragging = false;
    ovalStepBase = Math.round(ovalAngle);
    ovalTarget = ovalStepBase;
    ovalStepPhase = 0;
  }
});
window.addEventListener('pointermove', (e) => {
  if (!ovalDragging) return;
  const dx = e.clientX - ovalDragX;
  ovalDragX = e.clientX;
  ovalAngle -= dx * 0.0032;
  layoutOvalCars();
});

document.getElementById('fleet-prev')?.addEventListener('click', () => {
  const N = showcaseFleet.length;
  snapOvalTo((ovalActiveIdx - 1 + N) % N);
});
document.getElementById('fleet-next')?.addEventListener('click', () => {
  const N = showcaseFleet.length;
  snapOvalTo((ovalActiveIdx + 1) % N);
});
const fleetPlayBtn = document.getElementById('fleet-toggle-play');
fleetPlayBtn?.addEventListener('click', () => {
  ovalPlaying = !ovalPlaying;
  fleetPlayBtn.textContent = ovalPlaying ? 'PAUSE SHOWCASE' : 'RESUME SHOWCASE';
});
document.getElementById('oval-inspect-btn')?.addEventListener('click', () => {
  const item = showcaseFleet[ovalActiveIdx] || showcaseFleet[0];
  jumpToStudioModel(item.modelId);
});

// ==================== CHAPTER 8: BOX-FREE DARK MOTORSPORT TWIN DYNO TELEMETRY ====================
const cmpA = document.getElementById('cmp-a');
const cmpB = document.getElementById('cmp-b');
const cmpBars = document.getElementById('compare-bars');
const cmpImgA = document.getElementById('cmp-img-a');
const cmpImgB = document.getElementById('cmp-img-b');
const optHtml = models.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
cmpA.innerHTML = optHtml;
cmpB.innerHTML = optHtml;
cmpA.value = 'm5';
cmpB.value = 'm8';

function swapDuelImg(el, src, alt) {
  if (!el || el.getAttribute('src') === src) return;
  el.classList.add('fading');
  setTimeout(() => {
    el.src = src;
    el.alt = alt;
    el.onload = () => el.classList.remove('fading');
    setTimeout(() => el.classList.remove('fading'), 140);
  }, 110);
}

function renderCompare() {
  const a = models.find((m) => m.id === cmpA.value) || models[0];
  const b = models.find((m) => m.id === cmpB.value) || models[3];

  swapDuelImg(cmpImgA, a.image, a.name);
  swapDuelImg(cmpImgB, b.image, b.name);
  document.getElementById('cmp-sub-a').textContent = `${a.engine} · ${a.priceDisplay}`;
  document.getElementById('cmp-sub-b').textContent = `${b.engine} · ${b.priceDisplay}`;

  // Animate Twin Radial SVG Power Dyno Arcs
  const arcA = document.getElementById('dyno-arc-a');
  const arcB = document.getElementById('dyno-arc-b');
  const ratioA = Math.min(1, a.hpNum / 760);
  const ratioB = Math.min(1, b.hpNum / 760);
  if (arcA) arcA.style.strokeDashoffset = String((1 - ratioA) * 314);
  if (arcB) arcB.style.strokeDashoffset = String((1 - ratioB) * 251);

  const hpDiff = a.hpNum - b.hpNum;
  const deltaMain = document.getElementById('dyno-delta-main');
  const deltaSub = document.getElementById('dyno-delta-sub');
  if (deltaMain && deltaSub) {
    if (hpDiff === 0) {
      deltaMain.textContent = 'EQUAL';
      deltaSub.textContent = `${a.hpNum} PS MATCHED`;
      deltaSub.setAttribute('fill', '#ffffff');
    } else if (hpDiff > 0) {
      deltaMain.textContent = `+${hpDiff} PS`;
      deltaSub.textContent = `${a.shortName.toUpperCase()} LEADS`;
      deltaSub.setAttribute('fill', '#009ada');
    } else {
      deltaMain.textContent = `+${Math.abs(hpDiff)} PS`;
      deltaSub.textContent = `${b.shortName.toUpperCase()} LEADS`;
      deltaSub.setAttribute('fill', '#e7222e');
    }
  }

  const metrics = [
    {
      label: 'Horsepower',
      valA: a.hp, valB: b.hp,
      pA: (a.hpNum / 750) * 100, pB: (b.hpNum / 750) * 100,
      win: a.hpNum === b.hpNum ? 'tie' : a.hpNum > b.hpNum ? 'a' : 'b',
      delta: a.hpNum === b.hpNum ? 'EQUAL POWER' : `+${Math.abs(a.hpNum - b.hpNum)} PS`
    },
    {
      label: 'Peak Torque',
      valA: a.torque, valB: b.torque,
      pA: (a.torqueNum / 1150) * 100, pB: (b.torqueNum / 1150) * 100,
      win: a.torqueNum === b.torqueNum ? 'tie' : a.torqueNum > b.torqueNum ? 'a' : 'b',
      delta: a.torqueNum === b.torqueNum ? 'EQUAL TORQUE' : `+${Math.abs(a.torqueNum - b.torqueNum)} Nm`
    },
    {
      label: '0–100 km/h Sprint',
      valA: a.zeroToHundred, valB: b.zeroToHundred,
      pA: ((7.2 - a.accelNum) / 4.2) * 100, pB: ((7.2 - b.accelNum) / 4.2) * 100,
      win: a.accelNum === b.accelNum ? 'tie' : a.accelNum < b.accelNum ? 'a' : 'b',
      delta: a.accelNum === b.accelNum ? 'IDENTICAL' : `${Math.abs(a.accelNum - b.accelNum).toFixed(1)}s FASTER`
    },
    {
      label: 'Ex-Showroom (India)',
      valA: a.priceDisplay, valB: b.priceDisplay,
      pA: (a.priceInr / 26500000) * 100, pB: (b.priceInr / 26500000) * 100,
      win: a.priceInr === b.priceInr ? 'tie' : a.priceInr < b.priceInr ? 'a' : 'b',
      delta: a.priceInr === b.priceInr ? 'SAME PRICE' : `₹${(Math.abs(a.priceInr - b.priceInr) / 100000).toFixed(1)}L DIFF`
    }
  ];

  cmpBars.innerHTML = metrics
    .map(
      (r) => `
      <div class="spine-row">
        <div class="spine-val-a">
          <strong class="spine-num ${r.win === 'a' ? 'winner-a' : ''}">${r.valA}</strong>
          <div class="spine-track-a"><div class="spine-bar-a" style="width:${Math.min(100, Math.max(10, r.pA)).toFixed(1)}%"></div></div>
        </div>
        <div class="spine-center-label">
          <span>${r.label}</span>
          <em class="lead-${r.win}">${r.delta}</em>
        </div>
        <div class="spine-val-b">
          <strong class="spine-num ${r.win === 'b' ? 'winner-b' : ''}">${r.valB}</strong>
          <div class="spine-track-b"><div class="spine-bar-b" style="width:${Math.min(100, Math.max(10, r.pB)).toFixed(1)}%"></div></div>
        </div>
      </div>`
    )
    .join('');
}
cmpA.addEventListener('change', renderCompare);
cmpB.addEventListener('change', renderCompare);

// ==================== HANDS-FREE CINEMA AUTO-TOUR + CHAPTER RAIL SYNC ====================
let autoTour = false;
let tourStart = 0;
const TOUR_MS = 38000;
const tourBtn = document.getElementById('btn-auto-tour');
function toggleTour() {
  autoTour = !autoTour;
  tourBtn.classList.toggle('active', autoTour);
  const lbl = tourBtn.querySelector('.tour-label');
  if (lbl) lbl.textContent = autoTour ? 'Stop Tour' : 'Cinema Tour';
  if (autoTour) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    tourStart = performance.now();
  }
}
tourBtn.addEventListener('click', toggleTour);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') closeBuildDossier();
  else if (e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
    e.preventDefault();
    toggleTour();
  } else if (e.code === 'ArrowRight') stepModel(1);
  else if (e.code === 'ArrowLeft') stepModel(-1);
});

const showroomSec = document.getElementById('showroom');
const anatomySec = document.getElementById('anatomy');
const cockpitSec = document.getElementById('cockpit');
const paradeSec = document.getElementById('parade');
const globalFill = document.getElementById('global-scroll-fill');
const navLinksEl = document.getElementById('nav-links');
const navLinks = document.querySelectorAll('.nav-links a');
const navGlideBar = document.getElementById('nav-glide-bar');
const trackedSecs = ['showroom', 'studio-lineup', 'configurator', 'anatomy', 'cockpit', 'fleet-orbit', 'compare']
  .map((id) => document.getElementById(id))
  .filter(Boolean);

function positionNavGlide(targetLink) {
  if (!navGlideBar || !navLinksEl || !targetLink) return;
  const r = targetLink.getBoundingClientRect();
  const pr = navLinksEl.getBoundingClientRect();
  if (!r.width) return;
  navGlideBar.style.width = `${r.width.toFixed(1)}px`;
  navGlideBar.style.transform = `translateX(${(r.left - pr.left).toFixed(1)}px)`;
}
navLinks.forEach((a) => {
  a.addEventListener('mouseenter', () => positionNavGlide(a));
});
navLinksEl?.addEventListener('mouseleave', () => {
  const act = document.querySelector('.nav-links a.active') || navLinks[0];
  positionNavGlide(act);
});
window.addEventListener('resize', () => {
  positionNavGlide(document.querySelector('.nav-links a.active') || navLinks[0]);
  layoutOvalCars();
});

function secProgress(el) {
  const rect = el.getBoundingClientRect();
  const total = Math.max(1, el.offsetHeight - window.innerHeight);
  return Math.min(1, Math.max(0, -rect.top / total));
}

// Section isolation support (?section=showroom|studio-lineup|configurator|anatomy|cockpit|parade|fleet-orbit|compare|footer)
const qParams = new URLSearchParams(window.location.search);
const qSec = qParams.get('section');
const qP = qParams.get('p');
const forcedP = qP !== null ? Number(qP) : null;
if (qSec) {
  document.body.classList.add('instant-snap');
  document.documentElement.style.scrollBehavior = 'auto';
  document.getElementById('preloader')?.classList.add('done');
  if (qSec === 'footer') {
    document.querySelectorAll('section').forEach((s) => {
      if (s.id !== 'compare') s.style.display = 'none';
    });
  } else {
    document.querySelectorAll('section').forEach((s) => {
      if (s.id !== qSec) s.style.display = 'none';
      else if (['showroom', 'anatomy', 'cockpit', 'parade'].includes(s.id)) s.style.height = '100vh';
    });
  }
  window.scrollTo(0, 0);
}

function renderAllOnce() {
  renderShowroom(qSec === 'showroom' && forcedP !== null ? forcedP : smoothP.showroom);
  renderAnatomy(qSec === 'anatomy' && forcedP !== null ? forcedP : smoothP.anatomy);
  renderCockpit(qSec === 'cockpit' && forcedP !== null ? forcedP : smoothP.cockpit);
  renderParade(qSec === 'parade' && forcedP !== null ? forcedP : smoothP.parade);
  syncStageMode(models.find((x) => x.id === activeModelId));
}

let lastT = performance.now();
function loop(now) {
  if (!qSec) requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  if (autoTour) {
    const p = Math.min(1, (now - tourStart) / TOUR_MS);
    const maxS = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo({ top: p * maxS, behavior: 'instant' });
    if (p >= 1) toggleTour();
  }

  const maxDoc = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  if (globalFill) globalFill.style.width = `${Math.min(100, (window.scrollY / maxDoc) * 100).toFixed(1)}%`;

  // Smooth inertia lerp on all 4 real video scroll sections (60fps silky glide!)
  const lerp = 0.16;
  const tSh = qSec === 'showroom' && forcedP !== null ? forcedP : secProgress(showroomSec);
  const tAn = qSec === 'anatomy' && forcedP !== null ? forcedP : secProgress(anatomySec);
  const tCk = qSec === 'cockpit' && forcedP !== null ? forcedP : secProgress(cockpitSec);
  const tPr = qSec === 'parade' && forcedP !== null ? forcedP : secProgress(paradeSec);

  smoothP.showroom += (tSh - smoothP.showroom) * (qSec ? 1 : lerp);
  smoothP.anatomy  += (tAn - smoothP.anatomy)  * (qSec ? 1 : lerp);
  smoothP.cockpit  += (tCk - smoothP.cockpit)  * (qSec ? 1 : lerp);
  smoothP.parade   += (tPr - smoothP.parade)   * (qSec ? 1 : lerp);

  renderShowroom(smoothP.showroom);
  renderAnatomy(smoothP.anatomy);
  renderCockpit(smoothP.cockpit);
  renderParade(smoothP.parade);

  // Subtle autonomous 360° turntable rotation on BMW M5 when not dragging
  const curModel = models.find((x) => x.id === activeModelId);
  if (!qSec && !isDraggingOrbit && curModel && curModel.hasOrbit && orbitMode && banks.orbit.length > 0) {
    orbitProgress = (orbitProgress + dt * 0.055) % 1;
    renderOrbit();
  }

  // Commercial Step-Dwell Runway Motion:
  // Hold cleanly on center circular podium (DWELL_S), then glide in ONE crisp step Right -> Center -> Climb Out Top-Left!
  if (!qSec && !ovalDragging) {
    if (ovalTarget !== null) {
      const diff = ovalTarget - ovalAngle;
      ovalAngle += diff * Math.min(1, dt * 6.5);
      if (Math.abs(diff) < 0.003) {
        ovalAngle = ((ovalTarget % showcaseFleet.length) + showcaseFleet.length) % showcaseFleet.length;
        ovalStepBase = Math.round(ovalAngle);
        ovalTarget = null;
        ovalStepPhase = 0;
      }
      layoutOvalCars();
    } else if (ovalPlaying && !ovalHovering) {
      ovalStepPhase += dt;
      const totalCycle = DWELL_S + GLIDE_S;
      if (ovalStepPhase >= totalCycle) {
        ovalStepPhase -= totalCycle;
        ovalStepBase = (ovalStepBase + 1) % showcaseFleet.length;
      }
      if (ovalStepPhase <= DWELL_S) {
        ovalAngle = ovalStepBase;
      } else {
        const t = (ovalStepPhase - DWELL_S) / GLIDE_S;
        ovalAngle = (ovalStepBase + easeInOutQuart(t)) % showcaseFleet.length;
      }
      layoutOvalCars();
    }
  }

  // Highlight active chapter in indexed top navbar + slide magnetic M-tricolor underline
  if (!qSec) {
    let activeId = 'showroom';
    const midY = window.innerHeight * 0.45;
    for (const s of trackedSecs) {
      const r = s.getBoundingClientRect();
      if (r.top <= midY && r.bottom >= midY) activeId = s.id;
    }
    let activeLink = null;
    navLinks.forEach((a) => {
      const match = a.getAttribute('href') === `#${activeId}`;
      a.classList.toggle('active', match);
      if (match) activeLink = a;
    });
    if (activeLink && !navLinksEl?.matches(':hover')) positionNavGlide(activeLink);
  }
}

renderModelTabs();
selectModel('m5');
renderSwatches();
// Optional URL preset for verification (?wheel=bronze&caliper=red&dossier=1)
const qWheel = qParams.get('wheel');
const qCal = qParams.get('caliper');
if (qWheel) {
  const wb = document.querySelector(`#wheel-opts .opt-btn[data-key="${qWheel}"]`);
  if (wb) wb.click();
}
if (qCal) {
  const cb = document.querySelector(`#caliper-opts .opt-btn[data-key="${qCal}"]`);
  if (cb) cb.click();
}
refreshConfigurator();
const qStep = qParams.get('step');
if (qStep !== null && !Number.isNaN(Number(qStep))) {
  ovalAngle = Number(qStep);
  ovalStepBase = Math.floor(ovalAngle);
}
initOvalShowcase();
renderCompare();
positionNavGlide(document.querySelector('.nav-links a.active') || navLinks[0]);
if (qParams.get('dossier') === '1') openBuildDossier();
initFrameBanks();
loop(performance.now());
