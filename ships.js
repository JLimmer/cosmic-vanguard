/*!
 * Cosmic Vanguard - Ship Art Module
 * made by Grassfire Forge
 *
 * Procedural, high-resolution ship art. Every hull is painted once onto a
 * 3x offscreen canvas at startup ("sprite baking") and then blitted each
 * frame, so detailed metallic shading costs almost nothing at runtime.
 * Dynamic parts (thruster plumes, shield shimmer, muzzle flashes, damage
 * sparks, rotating boss rings and turrets) are drawn live on top.
 *
 * All art is original and generated in code. No external images or APIs.
 *
 * Coordinate convention: every ship is drawn centred on (0, 0) with its
 * nose pointing toward negative Y (up the screen). Enemies and bosses are
 * rotated 180 degrees by the game so they face the player.
 */
(function () {
  'use strict';

  const BAKE = 3; // sprite resolution multiplier
  const TAU = Math.PI * 2;

  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reducedMotion() { return !!(motionQuery && motionQuery.matches); }

  // ---------------------------------------------------------------------
  // Colour helpers
  // ---------------------------------------------------------------------
  function hexToRgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(h, a) { const [r, g, b] = hexToRgb(h); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; }
  function mix(h1, h2, t) {
    const a = hexToRgb(h1), b = hexToRgb(h2);
    const r = Math.round(a[0] + (b[0] - a[0]) * t), g = Math.round(a[1] + (b[1] - a[1]) * t), bl = Math.round(a[2] + (b[2] - a[2]) * t);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
  }
  const lighten = (h, t) => mix(h, '#ffffff', t);
  const darken = (h, t) => mix(h, '#000000', t);

  // ---------------------------------------------------------------------
  // Geometry helpers. A shape is a function that traces a path.
  // ---------------------------------------------------------------------
  const P = pts => c => { c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); };
  const ELL = (x, y, rx, ry, rot) => c => { c.moveTo(x + rx, y); c.ellipse(x, y, rx, ry, rot || 0, 0, TAU); };
  const RECT = (x, y, w, h, r) => c => { if (r) { c.roundRect(x, y, w, h, r); } else { c.rect(x, y, w, h); } };
  // Mirror a polygon across x = 0
  const mirror = pts => pts.map(p => [-p[0], p[1]]);

  function path(c, shape) { c.beginPath(); shape(c); }

  // ---------------------------------------------------------------------
  // Painting primitives
  // ---------------------------------------------------------------------

  // Soft drop shadow under a hull part (light comes from top-left, so the
  // shadow falls down-right).
  function shadow(c, shape, dx, dy, blur, alpha) {
    c.save();
    c.shadowColor = 'rgba(0,0,0,' + (alpha == null ? 0.55 : alpha) + ')';
    c.shadowBlur = blur == null ? 7 : blur;
    c.shadowOffsetX = dx == null ? 3 : dx;
    c.shadowOffsetY = dy == null ? 5 : dy;
    c.fillStyle = '#000';
    path(c, shape); c.fill();
    c.restore();
  }

  // Metallic hull fill with consistent top-left directional lighting,
  // a specular band and a dark rim on the lower-right edge.
  function metal(c, shape, base, opt) {
    opt = opt || {};
    const b = opt.bounds || [-60, -60, 60, 60];
    const g = c.createLinearGradient(b[0], b[1], b[2], b[3]);
    g.addColorStop(0, lighten(base, opt.hi == null ? 0.55 : opt.hi));
    g.addColorStop(0.28, lighten(base, 0.18));
    g.addColorStop(0.55, base);
    g.addColorStop(0.82, darken(base, 0.38));
    g.addColorStop(1, darken(base, opt.lo == null ? 0.68 : opt.lo));
    path(c, shape);
    c.fillStyle = g;
    c.fill();

    // Specular sheen: soft highlight blob toward the top-left
    if (opt.sheen !== false) {
      c.save();
      path(c, shape); c.clip();
      const cx = b[0] + (b[2] - b[0]) * 0.3, cy = b[1] + (b[3] - b[1]) * 0.28;
      const r = Math.max(b[2] - b[0], b[3] - b[1]) * 0.45;
      const s = c.createRadialGradient(cx, cy, 0, cx, cy, r);
      s.addColorStop(0, 'rgba(255,255,255,' + (opt.sheenAlpha == null ? 0.38 : opt.sheenAlpha) + ')');
      s.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = s;
      c.fillRect(b[0] - 20, b[1] - 20, b[2] - b[0] + 40, b[3] - b[1] + 40);
      c.restore();
    }

    // Outline: dark edge all round, then rim light on the lit side
    path(c, shape);
    c.lineJoin = 'round';
    c.strokeStyle = opt.edge || 'rgba(5,8,16,0.85)';
    c.lineWidth = opt.edgeWidth || 1.2;
    c.stroke();

    if (opt.rim !== false) {
      c.save();
      path(c, shape); c.clip();
      c.translate(1.1, 1.3);
      path(c, shape);
      const rg = c.createLinearGradient(b[0], b[1], b[2], b[3]);
      rg.addColorStop(0, opt.rimColor || 'rgba(235,245,255,0.85)');
      rg.addColorStop(0.45, 'rgba(255,255,255,0.15)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      c.strokeStyle = rg;
      c.lineWidth = opt.rimWidth || 2.2;
      c.stroke();
      c.restore();
    }
  }

  // Organic / chitin shading: rounder, wetter highlights.
  function organic(c, shape, base, opt) {
    opt = opt || {};
    const b = opt.bounds || [-60, -60, 60, 60];
    const cx = (b[0] + b[2]) / 2 - (b[2] - b[0]) * 0.15;
    const cy = (b[1] + b[3]) / 2 - (b[3] - b[1]) * 0.18;
    const r = Math.max(b[2] - b[0], b[3] - b[1]) * 0.62;
    const g = c.createRadialGradient(cx, cy, r * 0.05, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, r);
    g.addColorStop(0, lighten(base, 0.55));
    g.addColorStop(0.35, lighten(base, 0.12));
    g.addColorStop(0.75, base);
    g.addColorStop(1, darken(base, 0.7));
    path(c, shape);
    c.fillStyle = g;
    c.fill();
    path(c, shape);
    c.strokeStyle = 'rgba(10,4,2,0.8)';
    c.lineWidth = 1.2;
    c.stroke();
  }

  // Clip to a shape and run a painter (used for panel seams, stripes).
  function inside(c, shape, fn) {
    c.save();
    path(c, shape); c.clip();
    fn(c);
    c.restore();
  }

  function line(c, x1, y1, x2, y2, color, w) {
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2);
    c.strokeStyle = color; c.lineWidth = w || 1; c.lineCap = 'round'; c.stroke();
  }

  // Panel seams: dark groove with a lighter lip just below/right.
  function seam(c, pts, w) {
    w = w || 0.9;
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = w; c.stroke();
    c.save(); c.translate(0.6, 0.6);
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.strokeStyle = 'rgba(255,255,255,0.16)'; c.lineWidth = w * 0.7; c.stroke();
    c.restore();
  }

  function rivets(c, pts, r) {
    c.fillStyle = 'rgba(255,255,255,0.35)';
    pts.forEach(p => { c.beginPath(); c.arc(p[0], p[1], r || 0.8, 0, TAU); c.fill(); });
  }

  // Recessed glowing canopy / cockpit glass.
  function canopy(c, shape, glow, opt) {
    opt = opt || {};
    // recess
    c.save();
    c.translate(0.8, 1);
    path(c, shape); c.fillStyle = 'rgba(0,0,0,0.6)'; c.fill();
    c.restore();
    const b = opt.bounds || [-10, -20, 10, 20];
    const g = c.createLinearGradient(b[0], b[1], b[2], b[3]);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, lighten(glow, 0.45));
    g.addColorStop(0.7, glow);
    g.addColorStop(1, darken(glow, 0.6));
    c.save();
    c.shadowColor = glow; c.shadowBlur = opt.blur == null ? 8 : opt.blur;
    path(c, shape); c.fillStyle = g; c.fill();
    c.restore();
    // glass reflection streak
    inside(c, shape, cc => {
      cc.globalAlpha = 0.75;
      cc.fillStyle = '#ffffff';
      cc.beginPath();
      cc.ellipse(b[0] + (b[2] - b[0]) * 0.38, b[1] + (b[3] - b[1]) * 0.3, (b[2] - b[0]) * 0.16, (b[3] - b[1]) * 0.18, -0.5, 0, TAU);
      cc.fill();
    });
    path(c, shape); c.strokeStyle = opt.frame || 'rgba(20,26,40,0.9)'; c.lineWidth = 1; c.stroke();
  }

  // Glowing energy core / reactor / weak point.
  function core(c, x, y, r, color, opt) {
    opt = opt || {};
    const halo = c.createRadialGradient(x, y, r * 0.2, x, y, r * (opt.halo || 2.6));
    halo.addColorStop(0, rgba(color, 0.75));
    halo.addColorStop(1, rgba(color, 0));
    c.fillStyle = halo;
    c.beginPath(); c.arc(x, y, r * (opt.halo || 2.6), 0, TAU); c.fill();
    // housing ring
    if (opt.ring !== false) {
      c.beginPath(); c.arc(x, y, r * 1.35, 0, TAU);
      c.fillStyle = '#0b0f18'; c.fill();
      c.strokeStyle = 'rgba(200,215,235,0.5)'; c.lineWidth = 0.9; c.stroke();
    }
    const g = c.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.4, lighten(color, 0.3));
    g.addColorStop(1, darken(color, 0.25));
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  }

  // Engine nozzle seen from above/behind: dark bell with a glowing throat.
  function nozzle(c, x, y, w, h, glow) {
    const bell = RECT(x - w / 2, y, w, h, w * 0.3);
    metal(c, bell, '#4a5266', { bounds: [x - w / 2, y, x + w / 2, y + h], sheenAlpha: 0.3, rim: false });
    c.fillStyle = '#07090f';
    c.beginPath(); c.ellipse(x, y + h - h * 0.18, w * 0.36, h * 0.2, 0, 0, TAU); c.fill();
    c.save();
    c.shadowColor = glow; c.shadowBlur = 6;
    c.fillStyle = glow;
    c.beginPath(); c.ellipse(x, y + h - h * 0.18, w * 0.24, h * 0.12, 0, 0, TAU); c.fill();
    c.restore();
  }

  // Cannon barrel
  function barrel(c, x, y, w, len, base) {
    const s = RECT(x - w / 2, y - len, w, len, w * 0.35);
    metal(c, s, base || '#5b6478', { bounds: [x - w / 2, y - len, x + w / 2, y], sheenAlpha: 0.35 });
    c.fillStyle = '#0a0c12';
    c.fillRect(x - w * 0.3, y - len, w * 0.6, w * 0.5);
  }

  // Faction insignia: small original emblems.
  const INSIGNIA = {
    vanguard(c, x, y, s, color) { // winged chevron
      c.save(); c.translate(x, y); c.scale(s, s);
      c.fillStyle = color;
      c.beginPath(); c.moveTo(0, -5); c.lineTo(4, 1); c.lineTo(1.5, 0.5); c.lineTo(0, 4); c.lineTo(-1.5, 0.5); c.lineTo(-4, 1); c.closePath(); c.fill();
      c.restore();
    },
    drake(c, x, y, s, color) { // claw mark
      c.save(); c.translate(x, y); c.scale(s, s);
      c.strokeStyle = color; c.lineWidth = 1.2; c.lineCap = 'round';
      [-2.5, 0, 2.5].forEach(o => { c.beginPath(); c.moveTo(o - 1, -4); c.quadraticCurveTo(o + 1.5, 0, o + 0.5, 4); c.stroke(); });
      c.restore();
    },
    eclipse(c, x, y, s, color) { // crescent
      c.save(); c.translate(x, y); c.scale(s, s);
      c.fillStyle = color;
      c.beginPath(); c.arc(0, 0, 4, 0, TAU); c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath(); c.arc(1.8, -1, 3.4, 0, TAU); c.fill();
      c.restore();
    },
    shard(c, x, y, s, color) { // crystal shard
      c.save(); c.translate(x, y); c.scale(s, s);
      c.fillStyle = color;
      c.beginPath(); c.moveTo(0, -5); c.lineTo(3, 0); c.lineTo(0, 5); c.lineTo(-3, 0); c.closePath(); c.fill();
      c.restore();
    },
    sable(c, x, y, s, color) { // obsidian eye / diamond
      c.save(); c.translate(x, y); c.scale(s, s);
      c.strokeStyle = color; c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, -4.5); c.lineTo(5, 0); c.lineTo(0, 4.5); c.lineTo(-5, 0); c.closePath(); c.stroke();
      c.fillStyle = color; c.beginPath(); c.arc(0, 0, 1.6, 0, TAU); c.fill();
      c.restore();
    },
    brood(c, x, y, s, color) { // tri-lobed spore
      c.save(); c.translate(x, y); c.scale(s, s);
      c.fillStyle = color;
      for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + i * TAU / 3; c.beginPath(); c.arc(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 2, 0, TAU); c.fill(); }
      c.restore();
    },
    lattice(c, x, y, s, color) { // grid square
      c.save(); c.translate(x, y); c.scale(s, s);
      c.strokeStyle = color; c.lineWidth = 0.9;
      c.strokeRect(-4, -4, 8, 8);
      c.beginPath(); c.moveTo(-4, 0); c.lineTo(4, 0); c.moveTo(0, -4); c.lineTo(0, 4); c.stroke();
      c.restore();
    }
  };

  // ---------------------------------------------------------------------
  // Sprite baking
  // ---------------------------------------------------------------------
  const sprites = {};

  function bake(name, halfW, halfH, painter) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(halfW * 2 * BAKE);
    cv.height = Math.ceil(halfH * 2 * BAKE);
    const c = cv.getContext('2d');
    c.scale(BAKE, BAKE);
    c.translate(halfW, halfH);
    painter(c);
    sprites[name] = { canvas: cv, halfW, halfH };
    return sprites[name];
  }

  function blit(c, name, scale, alpha) {
    const s = sprites[name];
    if (!s) return;
    scale = scale || 1;
    if (alpha != null) { c.save(); c.globalAlpha *= alpha; }
    c.drawImage(s.canvas, -s.halfW * scale, -s.halfH * scale, s.halfW * 2 * scale, s.halfH * 2 * scale);
    if (alpha != null) c.restore();
  }

  // Live additive glow
  function glow(c, x, y, r, color, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.5, rgba(color, alpha * 0.35));
    g.addColorStop(1, rgba(color, 0));
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.restore();
  }

  // Plasma thruster plume streaming toward +Y (behind the ship).
  function plume(c, x, y, w, len, color, t, seed) {
    const rm = reducedMotion();
    const flick = rm ? 1 : 0.86 + 0.14 * Math.sin(t * 0.55 + seed * 2.1) + 0.05 * Math.sin(t * 1.7 + seed);
    const L = len * flick;
    c.save();
    c.globalCompositeOperation = 'lighter';
    const g = c.createLinearGradient(x, y, x, y + L);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.18, rgba(lighten(color, 0.35), 0.9));
    g.addColorStop(0.6, rgba(color, 0.45));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x - w / 2, y);
    c.quadraticCurveTo(x - w * 0.42, y + L * 0.55, x, y + L);
    c.quadraticCurveTo(x + w * 0.42, y + L * 0.55, x + w / 2, y);
    c.closePath();
    c.fill();
    // hot core
    const g2 = c.createLinearGradient(x, y, x, y + L * 0.55);
    g2.addColorStop(0, 'rgba(255,255,255,0.95)');
    g2.addColorStop(1, rgba(lighten(color, 0.5), 0));
    c.fillStyle = g2;
    c.beginPath();
    c.moveTo(x - w * 0.22, y);
    c.lineTo(x, y + L * 0.55);
    c.lineTo(x + w * 0.22, y);
    c.closePath();
    c.fill();
    c.restore();
  }

  function muzzleFlash(c, x, y, size, color) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    glow(c, x, y, size * 2.2, color, 0.8);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(x, y - size * 1.8); c.lineTo(x + size * 0.45, y - size * 0.3);
    c.lineTo(x + size * 1.1, y); c.lineTo(x + size * 0.4, y + size * 0.3);
    c.lineTo(x, y + size * 0.6); c.lineTo(x - size * 0.4, y + size * 0.3);
    c.lineTo(x - size * 1.1, y); c.lineTo(x - size * 0.45, y - size * 0.3);
    c.closePath(); c.fill();
    c.restore();
  }

  // =====================================================================
  // PLAYER: Vanguard Mk-IV
  // =====================================================================
  const VANGUARD = {
    hull: '#9fb0cc',
    cobalt: '#1f4fa8',
    accent: '#2f7dff',
    canopy: '#38d8ff',
    engine: '#43c8ff'
  };

  function paintVanguard(c, tier) {
    const V = VANGUARD;
    // tier: 0 base, higher = more weapon pods / armour visible
    const wings = P([[-9, -22], [-30, -2], [-58, 20], [-55, 30], [-34, 27], [-20, 34], [-12, 30]]);
    const wingsR = P(mirror([[-9, -22], [-30, -2], [-58, 20], [-55, 30], [-34, 27], [-20, 34], [-12, 30]]));
    const fuse = c => {
      c.moveTo(0, -60);
      c.bezierCurveTo(7, -50, 11, -36, 12, -18);
      c.bezierCurveTo(14, 0, 14, 18, 11, 32);
      c.lineTo(7, 40); c.lineTo(-7, 40); c.lineTo(-11, 32);
      c.bezierCurveTo(-14, 18, -14, 0, -12, -18);
      c.bezierCurveTo(-11, -36, -7, -50, 0, -60);
      c.closePath();
    };
    const nacL = RECT(-27, 14, 11, 28, 4);
    const nacR = RECT(16, 14, 11, 28, 4);

    // shadows
    shadow(c, wings, 4, 6, 9); shadow(c, wingsR, 4, 6, 9); shadow(c, fuse, 3, 6, 9);

    // engine nacelles behind wings
    [nacL, nacR].forEach(n => metal(c, n, '#5c6880', { bounds: [-28, 14, 28, 44] }));
    nozzle(c, -21.5, 36, 9, 8, V.engine);
    nozzle(c, 21.5, 36, 9, 8, V.engine);

    // wings
    [wings, wingsR].forEach((w, i) => {
      metal(c, w, V.hull, { bounds: [-58, -22, 58, 34] });
      inside(c, w, cc => {
        const s = i === 0 ? -1 : 1;
        // cobalt leading-edge stripe
        cc.fillStyle = rgba(V.cobalt, 0.9);
        cc.beginPath(); cc.moveTo(s * 9, -22); cc.lineTo(s * 30, -2); cc.lineTo(s * 58, 20); cc.lineTo(s * 55, 24); cc.lineTo(s * 28, 3); cc.lineTo(s * 9, -16); cc.closePath(); cc.fill();
        // panel seams
        seam(cc, [[s * 20, 4], [s * 44, 22]]);
        seam(cc, [[s * 30, 0], [s * 34, 27]]);
        seam(cc, [[s * 14, 10], [s * 26, 28]]);
        rivets(cc, [[s * 26, 12], [s * 36, 18], [s * 44, 24]], 0.7);
        // wingtip nav light housing
        cc.fillStyle = '#1a1f2c';
        cc.beginPath(); cc.arc(s * 54, 25, 2.4, 0, TAU); cc.fill();
      });
    });

    // fuselage
    metal(c, fuse, lighten(V.hull, 0.08), { bounds: [-14, -60, 14, 40] });
    inside(c, fuse, cc => {
      // dorsal cobalt spine stripe
      cc.fillStyle = rgba(V.cobalt, 0.85);
      cc.fillRect(-3, -56, 6, 16);
      // armour plate seams
      seam(cc, [[-12, -8], [12, -8]]);
      seam(cc, [[-13, 8], [13, 8]]);
      seam(cc, [[-12, 22], [12, 22]]);
      seam(cc, [[-6, -36], [-7, -10]]);
      seam(cc, [[6, -36], [7, -10]]);
      // side intakes
      cc.fillStyle = 'rgba(8,12,22,0.75)';
      cc.beginPath(); cc.moveTo(-12, -2); cc.lineTo(-8, 2); cc.lineTo(-8, 12); cc.lineTo(-13, 10); cc.closePath(); cc.fill();
      cc.beginPath(); cc.moveTo(12, -2); cc.lineTo(8, 2); cc.lineTo(8, 12); cc.lineTo(13, 10); cc.closePath(); cc.fill();
      rivets(cc, [[-9, -4], [9, -4], [-9, 19], [9, 19]], 0.7);
    });

    // nose sensor
    core(c, 0, -50, 1.8, '#ffd27a', { ring: false, halo: 3 });

    // canopy
    const can = c => { c.moveTo(0, -36); c.bezierCurveTo(5, -32, 5.5, -22, 4, -14); c.lineTo(-4, -14); c.bezierCurveTo(-5.5, -22, -5, -32, 0, -36); c.closePath(); };
    canopy(c, can, V.canopy, { bounds: [-5, -36, 5, -14] });

    // insignia on fuselage behind canopy
    INSIGNIA.vanguard(c, 0, 2, 1.1, '#f2c14e');

    // engine glow housings at fuselage rear
    nozzle(c, -5, 38, 5, 5, V.engine);
    nozzle(c, 5, 38, 5, 5, V.engine);

    // weapon pods (visible upgrades) - tier grows with laser upgrades
    if (tier >= 1) {
      [-40, 40].forEach(x => {
        metal(c, RECT(x - 4, 4, 8, 20, 3), '#6d7890', { bounds: [x - 4, 4, x + 4, 24] });
        core(c, x, 8, 1.8, '#ff5a3c', { ring: false, halo: 3 });
      });
    }
    if (tier >= 2) {
      [-46, 46].forEach(x => {
        metal(c, RECT(x - 3, 10, 6, 16, 2), '#55607a', { bounds: [x - 3, 10, x + 3, 26] });
        core(c, x, 13, 1.4, '#ffb13c', { ring: false, halo: 3 });
      });
    }
  }

  // Wing cannons are drawn live so they can recoil.
  function paintCannon(c) {
    barrel(c, 0, 10, 4.2, 26, '#7b869c');
    metal(c, RECT(-3.4, 4, 6.8, 8, 2), '#4c566c', { bounds: [-3.4, 4, 3.4, 12], rim: false });
  }

  function paintWingman(c) {
    const body = c => {
      c.moveTo(0, -30);
      c.lineTo(6, -16); c.lineTo(22, 2); c.lineTo(24, 12); c.lineTo(12, 9); c.lineTo(8, 20);
      c.lineTo(-8, 20); c.lineTo(-12, 9); c.lineTo(-24, 12); c.lineTo(-22, 2); c.lineTo(-6, -16);
      c.closePath();
    };
    shadow(c, body, 3, 4, 6);
    metal(c, body, '#b9a36a', { bounds: [-24, -30, 24, 20] });
    inside(c, body, cc => {
      cc.fillStyle = 'rgba(31,79,168,0.9)';
      cc.beginPath(); cc.moveTo(0, -30); cc.lineTo(6, -16); cc.lineTo(3, -14); cc.lineTo(0, -22); cc.lineTo(-3, -14); cc.lineTo(-6, -16); cc.closePath(); cc.fill();
      seam(cc, [[-18, 6], [-8, 2]]); seam(cc, [[18, 6], [8, 2]]);
      seam(cc, [[-7, 12], [7, 12]]);
    });
    canopy(c, ELL(0, -12, 3, 6), '#7fe3ff', { bounds: [-3, -18, 3, -6], blur: 5 });
    INSIGNIA.vanguard(c, 0, 6, 0.7, '#1f4fa8');
    nozzle(c, -5, 18, 5, 5, '#43c8ff');
    nozzle(c, 5, 18, 5, 5, '#43c8ff');
  }

  function paintProtector(c) {
    // Arcship Protector: broad armoured escort hull, pearl-white with cobalt keel
    const hull = c => {
      c.moveTo(0, -64);
      c.bezierCurveTo(14, -52, 24, -34, 27, -10);
      c.bezierCurveTo(30, 14, 26, 40, 14, 54);
      c.quadraticCurveTo(0, 62, -14, 54);
      c.bezierCurveTo(-26, 40, -30, 14, -27, -10);
      c.bezierCurveTo(-24, -34, -14, -52, 0, -64);
      c.closePath();
    };
    const wingL = P([[-20, -14], [-70, 4], [-74, 14], [-44, 26], [-22, 22]]);
    const wingR = P(mirror([[-20, -14], [-70, 4], [-74, 14], [-44, 26], [-22, 22]]));
    shadow(c, wingL, 4, 6, 9); shadow(c, wingR, 4, 6, 9); shadow(c, hull, 3, 6, 10);
    [wingL, wingR].forEach((w, i) => {
      metal(c, w, '#aeb9d6', { bounds: [-74, -14, 74, 26] });
      inside(c, w, cc => {
        const s = i === 0 ? -1 : 1;
        cc.fillStyle = 'rgba(28,90,200,0.85)';
        cc.beginPath(); cc.moveTo(s * 22, -12); cc.lineTo(s * 70, 5); cc.lineTo(s * 72, 9); cc.lineTo(s * 22, -7); cc.closePath(); cc.fill();
        seam(cc, [[s * 34, 2], [s * 42, 24]]);
        seam(cc, [[s * 50, 6], [s * 54, 20]]);
      });
    });
    metal(c, hull, '#e4eaf6', { bounds: [-30, -64, 30, 62], hi: 0.35, lo: 0.55 });
    inside(c, hull, cc => {
      // cobalt keel stripe
      const k = cc.createLinearGradient(-6, 0, 6, 0);
      k.addColorStop(0, '#123a8a'); k.addColorStop(0.5, '#2f6fe0'); k.addColorStop(1, '#0e2c6a');
      cc.fillStyle = k;
      cc.fillRect(-4.5, -60, 9, 116);
      // armour seams
      [-30, -12, 8, 28, 44].forEach(y => seam(cc, [[-30, y], [-5, y + 2]]) || seam(cc, [[5, y + 2], [30, y]]));
      seam(cc, [[-16, -40], [-18, 50]]); seam(cc, [[16, -40], [18, 50]]);
      rivets(cc, [[-12, -20], [12, -20], [-13, 18], [13, 18], [-12, 38], [12, 38]], 0.8);
    });
    canopy(c, ELL(0, -30, 6, 9), '#bfe6ff', { bounds: [-6, -39, 6, -21] });
    INSIGNIA.vanguard(c, 0, 20, 1.4, '#f2c14e');
    // side pods
    [-33, 33].forEach(x => {
      metal(c, RECT(x - 6, 14, 12, 32, 5), '#7f8aa9', { bounds: [x - 6, 14, x + 6, 46] });
      nozzle(c, x, 40, 9, 8, '#43d7ff');
    });
    nozzle(c, -10, 54, 8, 8, '#43d7ff');
    nozzle(c, 10, 54, 8, 8, '#43d7ff');
  }

  // =====================================================================
  // ENEMIES
  // =====================================================================

  // Drake Clans scout: wide swept manta interceptor, olive bronze, red tips
  function paintScout(c) {
    const body = c => {
      c.moveTo(0, -34);
      c.lineTo(14, -18); c.lineTo(40, -12); c.lineTo(88, 4); c.lineTo(92, 14);
      c.lineTo(60, 12); c.lineTo(36, 18); c.lineTo(14, 30); c.lineTo(6, 36);
      c.lineTo(-6, 36); c.lineTo(-14, 30); c.lineTo(-36, 18); c.lineTo(-60, 12);
      c.lineTo(-92, 14); c.lineTo(-88, 4); c.lineTo(-40, -12); c.lineTo(-14, -18);
      c.closePath();
    };
    shadow(c, body, 4, 5, 8);
    metal(c, body, '#4f6a3c', { bounds: [-92, -34, 92, 36] });
    inside(c, body, cc => {
      // bronze centre spine
      const s = cc.createLinearGradient(-10, 0, 10, 0);
      s.addColorStop(0, '#5a4420'); s.addColorStop(0.5, '#b08a45'); s.addColorStop(1, '#4a3618');
      cc.fillStyle = s;
      cc.beginPath(); cc.moveTo(0, -34); cc.lineTo(12, -10); cc.lineTo(9, 34); cc.lineTo(-9, 34); cc.lineTo(-12, -10); cc.closePath(); cc.fill();
      // wing armour plates
      seam(cc, [[-16, -8], [-60, 6]]); seam(cc, [[16, -8], [60, 6]]);
      seam(cc, [[-20, 6], [-56, 12]]); seam(cc, [[20, 6], [56, 12]]);
      seam(cc, [[-34, -10], [-30, 16]]); seam(cc, [[34, -10], [30, 16]]);
      cc.fillStyle = 'rgba(0,0,0,0.25)';
      cc.beginPath(); cc.moveTo(-40, -12); cc.lineTo(-88, 4); cc.lineTo(-84, 8); cc.lineTo(-40, -7); cc.closePath(); cc.fill();
      cc.beginPath(); cc.moveTo(40, -12); cc.lineTo(88, 4); cc.lineTo(84, 8); cc.lineTo(40, -7); cc.closePath(); cc.fill();
      rivets(cc, [[-46, 0], [-64, 4], [46, 0], [64, 4]], 0.9);
    });
    canopy(c, ELL(0, -14, 4.5, 8), '#ffb347', { bounds: [-5, -22, 5, -6], blur: 6 });
    INSIGNIA.drake(c, 0, 14, 1.1, '#e6c27a');
    // wingtip cannons
    core(c, -86, 10, 3, '#ff3b3b', { halo: 3 });
    core(c, 86, 10, 3, '#ff3b3b', { halo: 3 });
    nozzle(c, -6, 32, 6, 6, '#ff7a3c');
    nozzle(c, 6, 32, 6, 6, '#ff7a3c');
  }

  // Eclipse Sovereignty cruiser: crescent warbird with a hollow ring hull
  function paintCruiser(c) {
    const ring = c => {
      c.moveTo(0, -52);
      c.bezierCurveTo(46, -52, 84, -26, 86, 6);
      c.bezierCurveTo(86, 30, 60, 46, 30, 44);
      c.lineTo(40, 30);
      c.bezierCurveTo(56, 28, 66, 18, 64, 4);
      c.bezierCurveTo(62, -16, 36, -32, 0, -32);
      c.bezierCurveTo(-36, -32, -62, -16, -64, 4);
      c.bezierCurveTo(-66, 18, -56, 28, -40, 30);
      c.lineTo(-30, 44);
      c.bezierCurveTo(-60, 46, -86, 30, -86, 6);
      c.bezierCurveTo(-84, -26, -46, -52, 0, -52);
      c.closePath();
    };
    const head = c => {
      c.moveTo(0, -22);
      c.bezierCurveTo(14, -20, 20, -6, 18, 10);
      c.lineTo(12, 30); c.lineTo(-12, 30); c.lineTo(-18, 10);
      c.bezierCurveTo(-20, -6, -14, -20, 0, -22);
      c.closePath();
    };
    shadow(c, ring, 4, 6, 9);
    metal(c, ring, '#2f7a4c', { bounds: [-86, -52, 86, 46] });
    inside(c, ring, cc => {
      // feather / panel plating radiating outward
      for (let i = 0; i < 9; i++) {
        const a = Math.PI + (i + 0.5) * Math.PI / 9;
        seam(cc, [[Math.cos(a) * 36, Math.sin(a) * 34 - 4], [Math.cos(a) * 84, Math.sin(a) * 50 - 4]]);
      }
      // inner rim glow channel
      cc.strokeStyle = 'rgba(120,255,170,0.35)'; cc.lineWidth = 2;
      cc.beginPath(); cc.ellipse(0, -4, 66, 30, 0, Math.PI, TAU); cc.stroke();
    });
    // weapon tips at the crescent horns
    [-1, 1].forEach(s => {
      metal(c, P([[s * 30, 44], [s * 40, 30], [s * 44, 40], [s * 36, 52]]), '#3d8c5a', { bounds: [-44, 30, 44, 52] });
      core(c, s * 37, 46, 3, '#9dffb8', { halo: 3.2 });
    });
    shadow(c, head, 2, 3, 6);
    metal(c, head, '#245f3c', { bounds: [-20, -22, 20, 30] });
    inside(c, head, cc => { seam(cc, [[-18, 4], [18, 4]]); seam(cc, [[0, -20], [0, 28]]); });
    canopy(c, ELL(0, -8, 6, 7), '#d8ffe4', { bounds: [-6, -15, 6, -1], blur: 7 });
    INSIGNIA.eclipse(c, 0, 16, 1.2, '#b9ffd0');
    nozzle(c, -8, 27, 6, 6, '#6dff9a');
    nozzle(c, 8, 27, 6, 6, '#6dff9a');
  }

  // Shard Legion scarab: crystalline hexagonal beetle with carapace plates
  function paintScarab(c) {
    const shell = P([[0, -48], [26, -34], [40, -10], [36, 18], [22, 38], [0, 48], [-22, 38], [-36, 18], [-40, -10], [-26, -34]]);
    const legL = P([[-34, -14], [-50, -26], [-46, -18], [-36, -4]]);
    const legL2 = P([[-38, 8], [-52, 16], [-46, 20], [-34, 16]]);
    const legR = P(mirror([[-34, -14], [-50, -26], [-46, -18], [-36, -4]]));
    const legR2 = P(mirror([[-38, 8], [-52, 16], [-46, 20], [-34, 16]]));
    [legL, legL2, legR, legR2].forEach(l => metal(c, l, '#5a3a78', { bounds: [-52, -26, 52, 20], rim: false }));
    shadow(c, shell, 4, 5, 8);
    metal(c, shell, '#7a4bb0', { bounds: [-40, -48, 40, 48], hi: 0.5 });
    inside(c, shell, cc => {
      // crystal facets
      const facet = (pts, col, a) => { cc.beginPath(); cc.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(p => cc.lineTo(p[0], p[1])); cc.closePath(); cc.fillStyle = rgba(col, a); cc.fill(); };
      facet([[0, -48], [26, -34], [0, -12]], '#f0dcff', 0.28);
      facet([[0, -48], [-26, -34], [0, -12]], '#ffffff', 0.16);
      facet([[26, -34], [40, -10], [14, 0], [0, -12]], '#3a1d5c', 0.35);
      facet([[-26, -34], [-40, -10], [-14, 0], [0, -12]], '#c9a2ff', 0.14);
      facet([[-40, -10], [-36, 18], [-14, 14], [-14, 0]], '#2a1445', 0.4);
      facet([[40, -10], [36, 18], [14, 14], [14, 0]], '#4a2870', 0.3);
      facet([[0, 48], [22, 38], [14, 14], [0, 20]], '#e4ccff', 0.12);
      // split carapace line
      seam(cc, [[0, -12], [0, 48]], 1.1);
      seam(cc, [[-36, 18], [-14, 14], [0, 20], [14, 14], [36, 18]]);
    });
    // head mandibles
    [-1, 1].forEach(s => { metal(c, P([[s * 6, -44], [s * 14, -56], [s * 10, -42]]), '#9a6ad0', { bounds: [-14, -56, 14, -42], rim: false }); });
    core(c, 0, -4, 6, '#ff5cf0', { halo: 2.6 });
    core(c, -12, -22, 2.6, '#ff7cf5', { halo: 3 });
    core(c, 12, -22, 2.6, '#ff7cf5', { halo: 3 });
    INSIGNIA.shard(c, 0, 30, 1, '#f3d8ff');
  }

  // Sable Dominion obsidian: angular golden spearhead with black glass armour
  function paintObsidian(c) {
    const hull = P([[0, -84], [10, -40], [30, -30], [50, -16], [40, 20], [22, 40], [0, 46], [-22, 40], [-40, 20], [-50, -16], [-30, -30], [-10, -40]]);
    shadow(c, hull, 4, 6, 9);
    metal(c, hull, '#b9853f', { bounds: [-50, -84, 50, 46], hi: 0.5 });
    inside(c, hull, cc => {
      // black obsidian armour plates
      const plate = (pts) => {
        cc.beginPath(); cc.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(p => cc.lineTo(p[0], p[1])); cc.closePath();
        const g = cc.createLinearGradient(-30, -40, 30, 40);
        g.addColorStop(0, '#4a4458'); g.addColorStop(0.35, '#1c1a24'); g.addColorStop(1, '#07060a');
        cc.fillStyle = g; cc.fill();
        cc.strokeStyle = 'rgba(240,200,130,0.35)'; cc.lineWidth = 0.8; cc.stroke();
      };
      plate([[-30, -28], [-46, -15], [-38, 18], [-20, 8], [-18, -18]]);
      plate([[30, -28], [46, -15], [38, 18], [20, 8], [18, -18]]);
      plate([[-12, 14], [12, 14], [16, 36], [0, 42], [-16, 36]]);
      seam(cc, [[0, -82], [0, -44]]);
      seam(cc, [[-10, -40], [10, -40]]);
      rivets(cc, [[-24, -24], [24, -24], [-34, 4], [34, 4]], 0.9);
    });
    // central diamond reactor
    const dia = P([[0, -40], [15, -22], [0, -6], [-15, -22]]);
    metal(c, dia, '#d9a454', { bounds: [-15, -40, 15, -6] });
    core(c, 0, -23, 4.5, '#ff5a2d', { halo: 2.8 });
    canopy(c, ELL(0, -52, 3.5, 7), '#ffd27a', { bounds: [-4, -59, 4, -45], blur: 5 });
    INSIGNIA.sable(c, 0, 2, 1, '#f0c882');
    core(c, 0, 34, 3.4, '#ff4a2d', { halo: 3 });
    nozzle(c, -14, 38, 7, 7, '#ff8a3c');
    nozzle(c, 14, 38, 7, 7, '#ff8a3c');
  }

  // Triarch Brood bioship: organic tri-lobed creature with glowing veins
  function paintBio(c) {
    // Art faces up in sprite space (the game rotates bio by PI to face down)
    const lobeL = c => {
      c.moveTo(-5, -44);
      c.bezierCurveTo(-26, -30, -44, -6, -42, 18);
      c.bezierCurveTo(-40, 32, -26, 40, -18, 36);
      c.bezierCurveTo(-20, 20, -12, 6, -6, -4);
      c.closePath();
    };
    const lobeR = c => {
      c.moveTo(5, -44);
      c.bezierCurveTo(26, -30, 44, -6, 42, 18);
      c.bezierCurveTo(40, 32, 26, 40, 18, 36);
      c.bezierCurveTo(20, 20, 12, 6, 6, -4);
      c.closePath();
    };
    const tail = c => {
      c.moveTo(-7, 10);
      c.quadraticCurveTo(-4, 40, 0, 60);
      c.quadraticCurveTo(4, 40, 7, 10);
      c.closePath();
    };
    const body = c => {
      c.moveTo(0, -50);
      c.bezierCurveTo(12, -40, 14, -10, 10, 14);
      c.bezierCurveTo(8, 26, -8, 26, -10, 14);
      c.bezierCurveTo(-14, -10, -12, -40, 0, -50);
      c.closePath();
    };
    [lobeL, lobeR, tail].forEach(s => shadow(c, s, 3, 5, 7));
    [lobeL, lobeR].forEach(s => {
      organic(c, s, '#b5703c', { bounds: [-44, -44, 44, 40] });
      inside(c, s, cc => {
        // chitin ridges
        cc.strokeStyle = 'rgba(60,25,10,0.55)'; cc.lineWidth = 1.2;
        for (let i = 0; i < 5; i++) {
          cc.beginPath(); cc.moveTo(-40 + i * 2, -10 + i * 10); cc.quadraticCurveTo(-26, -14 + i * 10, -10, -6 + i * 8); cc.stroke();
          cc.beginPath(); cc.moveTo(40 - i * 2, -10 + i * 10); cc.quadraticCurveTo(26, -14 + i * 10, 10, -6 + i * 8); cc.stroke();
        }
        // glowing veins
        cc.save(); cc.shadowColor = '#8dff5a'; cc.shadowBlur = 6;
        cc.strokeStyle = 'rgba(150,255,90,0.8)'; cc.lineWidth = 1.3;
        cc.beginPath(); cc.moveTo(-8, -34); cc.quadraticCurveTo(-30, -10, -30, 26); cc.stroke();
        cc.beginPath(); cc.moveTo(8, -34); cc.quadraticCurveTo(30, -10, 30, 26); cc.stroke();
        cc.restore();
      });
    });
    organic(c, tail, '#9a5a30', { bounds: [-8, 10, 8, 60] });
    shadow(c, body, 2, 3, 6);
    organic(c, body, '#d08a4c', { bounds: [-14, -50, 14, 26] });
    inside(c, body, cc => {
      cc.strokeStyle = 'rgba(80,35,12,0.5)'; cc.lineWidth = 1;
      [-30, -20, -10, 0, 10].forEach(y => { cc.beginPath(); cc.moveTo(-12, y); cc.quadraticCurveTo(0, y + 4, 12, y); cc.stroke(); });
    });
    // eyes / bio cores
    core(c, -5, -34, 3, '#b6ff4a', { halo: 3 });
    core(c, 5, -34, 3, '#b6ff4a', { halo: 3 });
    core(c, 0, -12, 5, '#d8ff70', { halo: 2.6 });
    INSIGNIA.brood(c, 0, 8, 0.9, '#ffe0a8');
  }

  // Lattice Node cube: armoured machine cube with glowing green lattice
  function paintCube(c) {
    const front = RECT(-38, -30, 76, 68, 3);
    const top = P([[-38, -30], [-22, -46], [54, -46], [38, -30]]);
    const side = P([[38, -30], [54, -46], [54, 22], [38, 38]]);
    shadow(c, RECT(-38, -30, 92, 84), 5, 7, 10);
    metal(c, top, '#3a4440', { bounds: [-38, -46, 54, -30] });
    metal(c, side, '#1c2320', { bounds: [38, -46, 54, 38], hi: 0.3 });
    metal(c, front, '#2a332f', { bounds: [-38, -30, 38, 38] });
    const grid = (cc, x0, y0, x1, y1, step) => {
      cc.strokeStyle = 'rgba(60,255,110,0.55)'; cc.lineWidth = 1.1;
      cc.shadowColor = '#25ff5e'; cc.shadowBlur = 4;
      for (let x = x0 + step; x < x1; x += step) { cc.beginPath(); cc.moveTo(x, y0); cc.lineTo(x, y1); cc.stroke(); }
      for (let y = y0 + step; y < y1; y += step) { cc.beginPath(); cc.moveTo(x0, y); cc.lineTo(x1, y); cc.stroke(); }
      cc.shadowBlur = 0;
    };
    inside(c, front, cc => {
      grid(cc, -38, -30, 38, 38, 9.5);
      // armour frame
      cc.strokeStyle = 'rgba(0,0,0,0.6)'; cc.lineWidth = 4; cc.strokeRect(-36, -28, 72, 64);
      cc.fillStyle = 'rgba(0,0,0,0.35)'; cc.fillRect(-19, -11, 38, 30);
    });
    inside(c, top, cc => { cc.strokeStyle = 'rgba(60,255,110,0.35)'; cc.lineWidth = 1; for (let i = 0; i < 7; i++) { cc.beginPath(); cc.moveTo(-34 + i * 11, -30); cc.lineTo(-18 + i * 11, -46); cc.stroke(); } });
    inside(c, side, cc => { grid(cc, 38, -46, 54, 38, 9.5); });
    core(c, 0, 4, 9, '#5dff86', { halo: 2.4 });
    // corner nodes
    [[-32, -24], [32, -24], [-32, 32], [32, 32]].forEach(p => core(c, p[0], p[1], 2.4, '#7dff9e', { ring: false, halo: 3 }));
    INSIGNIA.lattice(c, 0, -20, 0.9, 'rgba(170,255,190,0.9)');
  }

  // =====================================================================
  // BOSSES (static hulls; rings, turrets and reactors animate live)
  // =====================================================================

  function armourPlateRow(c, pts, color) {
    c.fillStyle = color;
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(p => c.lineTo(p[0], p[1])); c.closePath(); c.fill();
  }

  // Vigilant Raider: hijacked heavy cruiser - broad armoured saucer, twin outrigger nacelles
  function paintVigilant(c) {
    const nacL = RECT(-74, -6, 16, 70, 7);
    const nacR = RECT(58, -6, 16, 70, 7);
    const strutL = P([[-60, 10], [-30, 4], [-30, 20], [-60, 26]]);
    const strutR = P(mirror([[-60, 10], [-30, 4], [-30, 20], [-60, 26]]));
    const hull = c => {
      c.moveTo(0, -62);
      c.bezierCurveTo(30, -60, 52, -44, 60, -20);
      c.lineTo(70, 10); c.lineTo(52, 34); c.lineTo(26, 46); c.lineTo(-26, 46); c.lineTo(-52, 34); c.lineTo(-70, 10);
      c.lineTo(-60, -20);
      c.bezierCurveTo(-52, -44, -30, -60, 0, -62);
      c.closePath();
    };
    [nacL, nacR, strutL, strutR].forEach(s => shadow(c, s, 4, 6, 8));
    [strutL, strutR].forEach(s => metal(c, s, '#6d7484', { bounds: [-60, 4, 60, 26] }));
    [nacL, nacR].forEach((n, i) => {
      metal(c, n, '#8b93a5', { bounds: [-74, -6, 74, 64] });
      const x = i === 0 ? -66 : 66;
      inside(c, n, cc => { cc.fillStyle = 'rgba(200,40,40,0.85)'; cc.fillRect(x - 8, 4, 16, 40); seam(cc, [[x - 8, 16], [x + 8, 16]]); seam(cc, [[x - 8, 32], [x + 8, 32]]); });
      nozzle(c, x, 58, 12, 9, '#ff5a3c');
    });
    shadow(c, hull, 4, 7, 10);
    metal(c, hull, '#a3abbb', { bounds: [-70, -62, 70, 46] });
    inside(c, hull, cc => {
      // pirate paint: dark red bands
      cc.fillStyle = 'rgba(130,24,28,0.85)';
      cc.beginPath(); cc.moveTo(-70, 12); cc.lineTo(70, 12); cc.lineTo(70, 22); cc.lineTo(-70, 22); cc.closePath(); cc.fill();
      cc.fillStyle = 'rgba(130,24,28,0.7)';
      cc.fillRect(-6, -62, 12, 40);
      // hull plating
      seam(cc, [[-60, -20], [60, -20]]);
      seam(cc, [[-66, 0], [66, 0]]);
      seam(cc, [[-52, 34], [52, 34]]);
      seam(cc, [[-30, -56], [-34, 44]]); seam(cc, [[30, -56], [34, 44]]);
      rivets(cc, [[-44, -10], [44, -10], [-40, 28], [40, 28], [-20, -40], [20, -40]], 1);
      // stolen registry scorch
      cc.fillStyle = 'rgba(0,0,0,0.25)'; cc.beginPath(); cc.ellipse(30, -30, 12, 6, 0.4, 0, TAU); cc.fill();
    });
    // bridge
    metal(c, ELL(0, -34, 14, 10), '#c9d0dc', { bounds: [-14, -44, 14, -24] });
    canopy(c, ELL(0, -35, 7, 4.5), '#9fdcff', { bounds: [-7, -40, 7, -30], blur: 5 });
    // forward weapon ports
    [-40, -22, 22, 40].forEach(x => { metal(c, RECT(x - 4, -58 + Math.abs(x) * 0.25, 8, 12, 2), '#5d6575', { bounds: [x - 4, -58, x + 4, -40], rim: false }); core(c, x, -54 + Math.abs(x) * 0.25, 2, '#ff4b4b', { ring: false, halo: 3 }); });
  }

  // Harvester Prime: mining vessel - industrial core with claw arms
  function paintHarvester(c) {
    const armL = c => { c.moveTo(-26, -20); c.bezierCurveTo(-70, -40, -100, -10, -92, 30); c.lineTo(-76, 22); c.bezierCurveTo(-80, -2, -60, -20, -28, -6); c.closePath(); };
    const armR = c => { c.moveTo(26, -20); c.bezierCurveTo(70, -40, 100, -10, 92, 30); c.lineTo(76, 22); c.bezierCurveTo(80, -2, 60, -20, 28, -6); c.closePath(); };
    const armL2 = P([[-30, 10], [-70, 40], [-60, 56], [-84, 60], [-56, 70], [-22, 30]]);
    const armR2 = P(mirror([[-30, 10], [-70, 40], [-60, 56], [-84, 60], [-56, 70], [-22, 30]]));
    const coreHull = c => {
      c.moveTo(0, -58);
      c.lineTo(26, -44); c.lineTo(36, -10); c.lineTo(32, 30); c.lineTo(16, 50); c.lineTo(-16, 50); c.lineTo(-32, 30); c.lineTo(-36, -10); c.lineTo(-26, -44);
      c.closePath();
    };
    [armL, armR, armL2, armR2].forEach(s => shadow(c, s, 4, 6, 8));
    [armL, armR].forEach((a, i) => {
      metal(c, a, '#8a5a22', { bounds: [-100, -40, 100, 30] });
      const s = i === 0 ? -1 : 1;
      inside(c, a, cc => { for (let k = 0; k < 5; k++) seam(cc, [[s * (40 + k * 10), -30], [s * (44 + k * 10), 20]]); });
      // drill tips
      metal(c, P([[s * 92, 30], [s * 76, 22], [s * 84, 44]]), '#c9ced8', { bounds: [-92, 22, 92, 44] });
    });
    [armL2, armR2].forEach(a => metal(c, a, '#6e4719', { bounds: [-84, 10, 84, 70] }));
    shadow(c, coreHull, 4, 7, 10);
    metal(c, coreHull, '#7a6a58', { bounds: [-36, -58, 36, 50] });
    inside(c, coreHull, cc => {
      // hazard stripes
      cc.save(); cc.beginPath(); cc.rect(-36, -50, 72, 10); cc.clip();
      for (let x = -50; x < 50; x += 10) { cc.fillStyle = ((x / 10) % 2 === 0) ? '#e0a020' : '#1a1408'; cc.beginPath(); cc.moveTo(x, -40); cc.lineTo(x + 6, -50); cc.lineTo(x + 11, -50); cc.lineTo(x + 5, -40); cc.closePath(); cc.fill(); }
      cc.restore();
      seam(cc, [[-36, -20], [36, -20]]); seam(cc, [[-34, 24], [34, 24]]);
      seam(cc, [[-16, -44], [-18, 50]]); seam(cc, [[16, -44], [18, 50]]);
      rivets(cc, [[-28, -12], [28, -12], [-26, 34], [26, 34]], 1.1);
    });
    // mining laser emitter at the front
    metal(c, RECT(-9, -70, 18, 16, 3), '#4d4438', { bounds: [-9, -70, 9, -54] });
    core(c, 0, -66, 4, '#ff9b28', { halo: 3 });
    nozzle(c, -12, 46, 10, 9, '#ff9b28');
    nozzle(c, 12, 46, 10, 9, '#ff9b28');
  }

  // Lattice Matron: diamond hive dreadnought
  function paintMatron(c) {
    const dia = P([[0, -96], [76, 0], [0, 96], [-76, 0]]);
    const wingL = P([[-50, -20], [-104, -6], [-96, 10], [-52, 22]]);
    const wingR = P(mirror([[-50, -20], [-104, -6], [-96, 10], [-52, 22]]));
    [wingL, wingR].forEach(w => shadow(c, w, 4, 6, 8));
    [wingL, wingR].forEach(w => { metal(c, w, '#2a3230', { bounds: [-104, -20, 104, 22] }); inside(c, w, cc => { cc.strokeStyle = 'rgba(60,255,110,0.5)'; cc.lineWidth = 1; for (let x = -100; x < 100; x += 8) { cc.beginPath(); cc.moveTo(x, -22); cc.lineTo(x + 6, 24); cc.stroke(); } }); });
    shadow(c, dia, 5, 7, 11);
    metal(c, dia, '#2c3336', { bounds: [-76, -96, 76, 96], hi: 0.45 });
    inside(c, dia, cc => {
      cc.shadowColor = '#25ff5e'; cc.shadowBlur = 3;
      cc.strokeStyle = 'rgba(70,255,120,0.45)'; cc.lineWidth = 1.1;
      for (let i = -90; i <= 90; i += 12) { cc.beginPath(); cc.moveTo(i, -100); cc.lineTo(i + 100, 0); cc.lineTo(i, 100); cc.stroke(); cc.beginPath(); cc.moveTo(i, -100); cc.lineTo(i - 100, 0); cc.lineTo(i, 100); cc.stroke(); }
      cc.shadowBlur = 0;
      // inner diamond plate
      cc.strokeStyle = 'rgba(150,255,180,0.5)'; cc.lineWidth = 2;
      cc.beginPath(); cc.moveTo(0, -60); cc.lineTo(46, 0); cc.lineTo(0, 60); cc.lineTo(-46, 0); cc.closePath(); cc.stroke();
    });
    [[0, -78], [60, 0], [0, 78], [-60, 0]].forEach(p => core(c, p[0], p[1], 4.5, '#4bff88', { halo: 2.8 }));
    INSIGNIA.lattice(c, 0, -40, 1.3, 'rgba(170,255,190,0.85)');
  }

  // Quantum Anomaly: crystalline shards around an energy core (rings live)
  function paintAnomaly(c) {
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + 0.2;
      c.save(); c.rotate(a);
      const shard = P([[0, -58], [9, -76], [0, -100 - (i % 2) * 8], [-9, -76]]);
      shadow(c, shard, 3, 4, 6, 0.4);
      const g = c.createLinearGradient(-9, -100, 9, -58);
      g.addColorStop(0, 'rgba(255,230,255,0.95)'); g.addColorStop(0.5, 'rgba(190,110,255,0.85)'); g.addColorStop(1, 'rgba(70,30,140,0.9)');
      path(c, shard); c.fillStyle = g; c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1; c.stroke();
      line(c, 0, -60, 0, -100 - (i % 2) * 8, 'rgba(255,255,255,0.35)', 0.8);
      c.restore();
    }
    // inner crystal ring housing
    const hs = c.createRadialGradient(-10, -10, 4, 0, 0, 52);
    hs.addColorStop(0, '#6a4aa8'); hs.addColorStop(0.7, '#2a1a55'); hs.addColorStop(1, '#0c0620');
    c.fillStyle = hs; c.beginPath(); c.arc(0, 0, 50, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(230,210,255,0.7)'; c.lineWidth = 2; c.stroke();
  }

  // Obsidian Monarch: dreadnought with swept armour wings
  function paintMonarch(c) {
    const wingL = c => { c.moveTo(-30, -30); c.bezierCurveTo(-80, -40, -118, -10, -112, 36); c.lineTo(-92, 26); c.bezierCurveTo(-90, 0, -66, -12, -34, -6); c.closePath(); };
    const wingR = c => { c.moveTo(30, -30); c.bezierCurveTo(80, -40, 118, -10, 112, 36); c.lineTo(92, 26); c.bezierCurveTo(90, 0, 66, -12, 34, -6); c.closePath(); };
    const hull = c => {
      c.moveTo(0, -78);
      c.bezierCurveTo(26, -66, 44, -40, 46, -6);
      c.bezierCurveTo(48, 30, 34, 60, 0, 70);
      c.bezierCurveTo(-34, 60, -48, 30, -46, -6);
      c.bezierCurveTo(-44, -40, -26, -66, 0, -78);
      c.closePath();
    };
    [wingL, wingR].forEach(w => shadow(c, w, 5, 7, 9));
    [wingL, wingR].forEach((w, i) => {
      metal(c, w, '#3a2040', { bounds: [-118, -40, 118, 36], hi: 0.45 });
      const s = i === 0 ? -1 : 1;
      inside(c, w, cc => {
        cc.strokeStyle = 'rgba(255,140,255,0.35)'; cc.lineWidth = 1.2;
        for (let k = 0; k < 4; k++) { cc.beginPath(); cc.moveTo(s * (50 + k * 16), -34 + k * 4); cc.lineTo(s * (56 + k * 16), 30); cc.stroke(); }
      });
      core(c, s * 104, 26, 3.5, '#ff8cff', { halo: 3 });
    });
    shadow(c, hull, 4, 7, 11);
    metal(c, hull, '#4a2452', { bounds: [-48, -78, 48, 70], hi: 0.5 });
    inside(c, hull, cc => {
      // obsidian crown plates
      const plate = pts => { cc.beginPath(); cc.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(p => cc.lineTo(p[0], p[1])); cc.closePath(); const g = cc.createLinearGradient(-30, -60, 30, 60); g.addColorStop(0, '#5a5068'); g.addColorStop(0.4, '#1a1420'); g.addColorStop(1, '#05040a'); cc.fillStyle = g; cc.fill(); cc.strokeStyle = 'rgba(255,160,255,0.3)'; cc.lineWidth = 0.9; cc.stroke(); };
      plate([[-30, -40], [-42, -10], [-30, 20], [-16, 0], [-16, -30]]);
      plate([[30, -40], [42, -10], [30, 20], [16, 0], [16, -30]]);
      plate([[-20, 34], [20, 34], [14, 58], [0, 64], [-14, 58]]);
      seam(cc, [[0, -76], [0, -50]]);
      rivets(cc, [[-24, 26], [24, 26]], 1);
    });
    // crown spikes
    [-1, 1].forEach(s => metal(c, P([[s * 14, -66], [s * 26, -92], [s * 24, -60]]), '#6a3a72', { bounds: [-26, -92, 26, -60] }));
    canopy(c, ELL(0, -52, 6, 9), '#ffb0ff', { bounds: [-6, -61, 6, -43] });
    nozzle(c, -16, 62, 10, 9, '#ff7cf0');
    nozzle(c, 16, 62, 10, 9, '#ff7cf0');
  }

  // Warlord Varlis: supreme command dreadnought, broad arrowhead
  function paintVarlis(c) {
    const hull = P([[0, -92], [40, -60], [100, -30], [118, -4], [70, 6], [60, 60], [34, 78], [0, 58], [-34, 78], [-60, 60], [-70, 6], [-118, -4], [-100, -30], [-40, -60]]);
    const bladeL = P([[-100, -30], [-124, -44], [-112, -8]]);
    const bladeR = P(mirror([[-100, -30], [-124, -44], [-112, -8]]));
    [bladeL, bladeR].forEach(b => metal(c, b, '#1e2a10', { bounds: [-124, -44, 124, -8] }));
    shadow(c, hull, 5, 8, 12);
    metal(c, hull, '#33471f', { bounds: [-118, -92, 118, 78], hi: 0.45 });
    inside(c, hull, cc => {
      // layered armour
      cc.fillStyle = 'rgba(0,0,0,0.28)';
      cc.beginPath(); cc.moveTo(0, -70); cc.lineTo(80, -22); cc.lineTo(60, -10); cc.lineTo(0, -46); cc.lineTo(-60, -10); cc.lineTo(-80, -22); cc.closePath(); cc.fill();
      seam(cc, [[0, -90], [0, 56]], 1.2);
      seam(cc, [[-40, -58], [-50, 50]]); seam(cc, [[40, -58], [50, 50]]);
      seam(cc, [[-100, -4], [-60, 4], [0, 20], [60, 4], [100, -4]]);
      // gold command trim
      cc.strokeStyle = 'rgba(230,190,80,0.7)'; cc.lineWidth = 2;
      cc.beginPath(); cc.moveTo(-36, -56); cc.lineTo(0, -84); cc.lineTo(36, -56); cc.stroke();
      rivets(cc, [[-70, -20], [70, -20], [-44, 40], [44, 40], [-90, -8], [90, -8]], 1.2);
    });
    // forward lance emitter
    metal(c, P([[0, -92], [8, -70], [-8, -70]]), '#c9a24a', { bounds: [-8, -92, 8, -70] });
    canopy(c, ELL(0, -40, 8, 11), '#d8ff6a', { bounds: [-8, -51, 8, -29] });
    INSIGNIA.drake(c, 0, 10, 1.8, '#e6c86a');
    [-1, 1].forEach(s => { core(c, s * 84, -14, 4, '#c3ff3a', { halo: 3 }); core(c, s * 30, -16, 4.4, '#c3ff3a', { halo: 3 }); });
    [-44, -20, 20, 44].forEach(x => nozzle(c, x, 64 - Math.abs(x) * 0.2, 10, 9, '#b6ff4a'));
  }

  // =====================================================================
  // Public drawing API
  // =====================================================================
  let baked = false;
  function bakeAll() {
    if (baked) return;
    baked = true;
    bake('player0', 70, 76, c => paintVanguard(c, 0));
    bake('player1', 70, 76, c => paintVanguard(c, 1));
    bake('player2', 70, 76, c => paintVanguard(c, 2));
    bake('cannon', 6, 18, c => { c.translate(0, 2); paintCannon(c); });
    bake('wingman', 30, 34, paintWingman);
    bake('protector', 84, 80, paintProtector);
    bake('scout', 100, 46, paintScout);
    bake('cruiser', 94, 62, paintCruiser);
    bake('scarab', 60, 64, paintScarab);
    bake('obsidian', 58, 92, paintObsidian);
    bake('bio', 54, 68, paintBio);
    bake('cube', 64, 56, c => { c.translate(-8, 4); paintCube(c); });
    bake('boss:Vigilant Raider', 86, 80, paintVigilant);
    bake('boss:Harvester Prime', 110, 86, paintHarvester);
    bake('boss:Lattice Matron', 112, 106, paintMatron);
    bake('boss:Quantum Anomaly', 116, 116, paintAnomaly);
    bake('boss:Obsidian Monarch', 126, 104, paintMonarch);
    bake('boss:Warlord Varlis', 132, 104, paintVarlis);
  }

  // Enemy in-game scales: tuned to sit inside each class hitbox.
  const ENEMY_SCALE = { scout: 0.6, cruiser: 0.6, scarab: 0.62, obsidian: 0.6, bio: 0.62, cube: 0.78 };
  const ENEMY_ENGINE = {
    scout: { pts: [[-6, 37], [6, 37]], color: '#ff7a3c', len: 14, w: 4 },
    cruiser: { pts: [[-8, 31], [8, 31]], color: '#6dff9a', len: 14, w: 4 },
    scarab: { pts: [[0, 46]], color: '#ff5cf0', len: 10, w: 5 },
    obsidian: { pts: [[-14, 44], [14, 44]], color: '#ff8a3c', len: 14, w: 5 },
    bio: { pts: [], color: '#b6ff4a', len: 0, w: 0 },
    cube: { pts: [], color: '#5dff86', len: 0, w: 0 }
  };

  function drawEnemy(c, enemy, t) {
    bakeAll();
    const type = ENEMY_SCALE[enemy.type] ? enemy.type : 'scout';
    const s = ENEMY_SCALE[type];
    const eng = ENEMY_ENGINE[type];
    c.save();
    c.scale(s, s);
    eng.pts.forEach((p, i) => plume(c, p[0], p[1], eng.w, eng.len, eng.color, t, i + 1));
    blit(c, type);
    // live glows
    if (type === 'cube') {
      const pulse = reducedMotion() ? 0.5 : 0.45 + 0.3 * Math.sin(t * 0.1);
      glow(c, 0, 4, 22, '#5dff86', pulse);
    } else if (type === 'scarab') {
      const pulse = reducedMotion() ? 0.45 : 0.4 + 0.25 * Math.sin(t * 0.14);
      glow(c, 0, -4, 16, '#ff5cf0', pulse);
    } else if (type === 'bio') {
      const pulse = reducedMotion() ? 0.4 : 0.35 + 0.25 * Math.sin(t * 0.18);
      glow(c, 0, -12, 14, '#d8ff70', pulse);
    }
    c.restore();
  }

  function drawWingmanSprite(c, t, seed) {
    bakeAll();
    plume(c, -5, 22, 3.5, 12, '#43c8ff', t, seed);
    plume(c, 5, 22, 3.5, 12, '#43c8ff', t, seed + 1);
    blit(c, 'wingman');
  }

  function drawPlayer(c, p, t) {
    bakeAll();
    const rm = reducedMotion();
    const thrust = Math.max(0, Math.min(1, p.thrust == null ? 0.35 : p.thrust));
    const boost = 0.55 + thrust * 0.9;

    if (p.isProtector) {
      [[-33, 47], [33, 47], [-10, 61], [10, 61]].forEach((e, i) => plume(c, e[0], e[1], 7, 26 * boost, '#43d7ff', t, i));
      blit(c, 'protector');
    } else {
      const tier = p.tier || 0;
      [[-21.5, 43], [21.5, 43], [-5, 42], [5, 42]].forEach((e, i) => plume(c, e[0], e[1], i < 2 ? 7 : 4, (i < 2 ? 30 : 18) * boost, '#43c8ff', t, i));
      // wing cannons with recoil
      const recoil = p.recoil || 0;
      const flash = p.muzzle || 0;
      [-35, 35].forEach(x => {
        c.save(); c.translate(x, 8 + recoil * 3);
        blit(c, 'cannon');
        c.restore();
        if (flash > 0) muzzleFlash(c, x, -12 + recoil * 3, 3 + flash * 3, p.rapid ? '#ff5a3c' : '#7fdcff');
      });
      blit(c, 'player' + Math.max(0, Math.min(2, tier)));

      // damage: scorch marks and sparks when shields are low
      const hpRatio = p.maxHp ? p.hp / p.maxHp : 1;
      if (hpRatio < 0.5) {
        c.save();
        c.globalAlpha = Math.min(0.8, (0.5 - hpRatio) * 1.8);
        c.fillStyle = '#0a0705';
        [[-8, 14, 6], [10, -4, 4], [-24, 18, 5], [20, 22, 4]].forEach(s => { c.beginPath(); c.ellipse(s[0], s[1], s[2], s[2] * 0.7, 0.5, 0, TAU); c.fill(); });
        c.restore();
      }
      if (hpRatio < 0.35 && !rm) {
        // smoke wisps and sparks
        for (let i = 0; i < 2; i++) {
          const ph = (t * 0.04 + i * 0.5) % 1;
          c.fillStyle = 'rgba(90,90,90,' + (0.35 * (1 - ph)) + ')';
          c.beginPath(); c.arc(-8 + Math.sin(t * 0.1 + i) * 3, 14 + ph * 26, 3 + ph * 6, 0, TAU); c.fill();
        }
        if (Math.floor(t / 6) % 3 === 0) {
          c.strokeStyle = '#ffd36a'; c.lineWidth = 1.2;
          for (let i = 0; i < 3; i++) { const a = t * 0.7 + i * 2; c.beginPath(); c.moveTo(10, -4); c.lineTo(10 + Math.cos(a) * 9, -4 + Math.sin(a) * 9); c.stroke(); }
        }
      }
    }

    // shield shimmer ring
    const hit = p.shieldHit || 0;
    c.save();
    const base = hit > 0 ? 0.35 + hit * 0.06 : 0.12;
    const shimmer = rm ? base : base + 0.05 * Math.sin(t * 0.12);
    c.strokeStyle = 'rgba(90,210,255,' + shimmer + ')';
    c.lineWidth = hit > 0 ? 2.5 : 1.2;
    c.shadowColor = '#3cc8ff'; c.shadowBlur = hit > 0 ? 14 : 6;
    c.beginPath(); c.ellipse(0, 0, p.isProtector ? 80 : 64, p.isProtector ? 80 : 70, 0, 0, TAU); c.stroke();
    if (hit > 0 && !rm) {
      c.strokeStyle = 'rgba(200,245,255,' + (hit / 10) * 0.8 + ')';
      c.setLineDash([6, 10]); c.lineDashOffset = -t * 2;
      c.beginPath(); c.ellipse(0, 0, (p.isProtector ? 82 : 66) + (10 - hit), (p.isProtector ? 82 : 72) + (10 - hit), 0, 0, TAU); c.stroke();
    }
    c.restore();
  }

  function drawBoss(c, boss, t) {
    bakeAll();
    const name = boss.name;
    const rm = reducedMotion();
    const tt = rm ? 0 : t;
    const hurt = boss.maxHp ? 1 - boss.hp / boss.maxHp : 0;
    c.save();
    c.scale(0.95, 0.95);

    if (name === 'Vigilant Raider') {
      [[-66, 66], [66, 66]].forEach((e, i) => plume(c, e[0], e[1], 10, 30, '#ff5a3c', t, i));
      blit(c, 'boss:' + name);
      // rotating turret ring around the main reactor
      c.save(); c.translate(0, 4); c.rotate(tt * 0.015);
      c.strokeStyle = 'rgba(220,230,245,0.55)'; c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, 24, 0, TAU); c.stroke();
      for (let i = 0; i < 4; i++) { c.rotate(TAU / 4); metal(c, RECT(-4, -34, 8, 12, 2), '#6d7484', { bounds: [-4, -34, 4, -22], rim: false }); }
      c.restore();
      core(c, 0, 4, 9 + (rm ? 0 : Math.sin(t * 0.1) * 1.2), '#ff3b3b', { halo: 2.6 + hurt });
    } else if (name === 'Harvester Prime') {
      [[-12, 54], [12, 54]].forEach((e, i) => plume(c, e[0], e[1], 8, 24, '#ff9b28', t, i));
      blit(c, 'boss:' + name);
      // rotating drill ring
      c.save(); c.rotate(tt * 0.03);
      c.strokeStyle = 'rgba(255,180,80,0.5)'; c.lineWidth = 2; c.setLineDash([8, 8]);
      c.beginPath(); c.arc(0, 0, 46, 0, TAU); c.stroke();
      c.restore();
      core(c, 0, 2, 11 + (rm ? 0 : Math.sin(t * 0.12) * 1.5), '#ffb13c', { halo: 2.6 + hurt });
    } else if (name === 'Lattice Matron') {
      blit(c, 'boss:' + name);
      c.save(); c.rotate(-tt * 0.012);
      c.strokeStyle = 'rgba(120,255,160,0.6)'; c.lineWidth = 2.5;
      c.beginPath();
      for (let i = 0; i < 6; i++) { const a = i * TAU / 6; const x = Math.cos(a) * 34, y = Math.sin(a) * 34; if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); }
      c.closePath(); c.stroke();
      for (let i = 0; i < 6; i++) { const a = i * TAU / 6; core(c, Math.cos(a) * 34, Math.sin(a) * 34, 2.4, '#7dff9e', { ring: false, halo: 3 }); }
      c.restore();
      core(c, 0, 0, 15 + (rm ? 0 : Math.sin(t * 0.14) * 2), '#4bff88', { halo: 2.6 + hurt });
    } else if (name === 'Quantum Anomaly') {
      blit(c, 'boss:' + name);
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 3; k++) {
        c.save(); c.rotate(tt * (0.02 + k * 0.012) * (k % 2 ? -1 : 1) + k);
        c.strokeStyle = ['rgba(255,140,255,0.85)', 'rgba(170,200,255,0.8)', 'rgba(255,255,255,0.7)'][k];
        c.lineWidth = 3 - k * 0.6;
        c.beginPath(); c.ellipse(0, 0, 40 - k * 6, 26 - k * 4, 0, 0, Math.PI * (1.3 + k * 0.15)); c.stroke();
        c.restore();
      }
      const pulse = rm ? 1 : 1 + 0.08 * Math.sin(t * 0.16);
      const g = c.createRadialGradient(0, 0, 2, 0, 0, 40 * pulse);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, '#ff9cff'); g.addColorStop(0.7, 'rgba(150,60,255,0.55)'); g.addColorStop(1, 'rgba(80,0,160,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, 40 * pulse, 0, TAU); c.fill();
      c.restore();
    } else if (name === 'Obsidian Monarch') {
      [[-16, 70], [16, 70]].forEach((e, i) => plume(c, e[0], e[1], 8, 26, '#ff7cf0', t, i));
      blit(c, 'boss:' + name);
      c.save(); c.rotate(tt * 0.01);
      c.strokeStyle = 'rgba(255,160,255,0.45)'; c.lineWidth = 2.5; c.setLineDash([14, 10]);
      c.beginPath(); c.ellipse(0, 4, 62, 56, 0, 0, TAU); c.stroke();
      c.restore();
      core(c, 0, 2, 12 + (rm ? 0 : Math.sin(t * 0.1) * 1.5), '#ff8cff', { halo: 2.6 + hurt });
      core(c, -24, -8, 4, '#ffb0ff', { halo: 3 }); core(c, 24, -8, 4, '#ffb0ff', { halo: 3 });
    } else { // Warlord Varlis
      [[-44, 70], [-20, 72], [20, 72], [44, 70]].forEach((e, i) => plume(c, e[0], e[1], 8, 28, '#b6ff4a', t, i));
      blit(c, 'boss:' + name);
      c.save(); c.translate(0, 30); c.rotate(tt * 0.02);
      for (let i = 0; i < 3; i++) { c.rotate(TAU / 3); metal(c, RECT(-3, -22, 6, 10, 2), '#8a7a3a', { bounds: [-3, -22, 3, -12], rim: false }); }
      c.restore();
      core(c, 0, 30, 12 + (rm ? 0 : Math.sin(t * 0.12) * 1.5), '#c3ff3a', { halo: 2.6 + hurt });
    }

    // battle damage: scorch marks as the boss weakens
    if (hurt > 0.4) {
      c.save();
      c.globalAlpha = Math.min(0.7, (hurt - 0.4) * 1.4);
      c.fillStyle = '#080504';
      [[-20, -10, 9], [24, 16, 7], [6, -30, 6], [-30, 26, 6]].forEach(s => { c.beginPath(); c.ellipse(s[0], s[1], s[2], s[2] * 0.7, 0.3, 0, TAU); c.fill(); });
      c.restore();
    }
    c.restore();
  }

  // Showcase draw for menus: draws a named craft centred, optionally banked.
  // kind: 'player' | 'protector' | 'wingman' | enemy type | 'boss:<name>'
  function drawShowcase(c, kind, t, opt) {
    bakeAll();
    opt = opt || {};
    const rm = reducedMotion();
    c.save();
    if (opt.bank && !rm) {
      const b = Math.sin(t * 0.02) * 0.18;
      c.rotate(b);
      c.scale(1 - Math.abs(b) * 0.25, 1);
    }
    if (kind === 'player') {
      drawPlayer(c, { hp: 100, maxHp: 100, tier: opt.tier || 0, thrust: 0.6 }, t);
    } else if (kind === 'protector') {
      drawPlayer(c, { hp: 100, maxHp: 100, isProtector: true, thrust: 0.6 }, t);
    } else if (kind === 'wingman') {
      drawWingmanSprite(c, t, 0);
    } else if (kind.indexOf('boss:') === 0) {
      drawBoss(c, { name: kind.slice(5), hp: 100, maxHp: 100 }, t);
    } else {
      drawEnemy(c, { type: kind }, t);
    }
    c.restore();
  }

  window.ShipArt = { bakeAll, drawPlayer, drawEnemy, drawBoss, drawWingman: drawWingmanSprite, drawShowcase, reducedMotion, sprites, BAKE };
})();
