export default function(API, params){
  const { OperationType, VariableType, ConnectionState, AllowFlags, Direction, CollisionFlags, CameraFollow, BackgroundType, GamePlayState, BanEntryType, Callback, Utils, Room, Replay, Query, Library, RoomConfig, Plugin, Renderer, Errors, Language, EventFactory, Impl } = API;

  Object.setPrototypeOf(this, Renderer.prototype);
  Renderer.call(this, { // Every renderer should have a unique name.
    name: "PIXI",
    version: "1.0",
    author: "abc & JerryOldson",
    description: `This is the defaultRenderer implemented using the pixi.js renderer which also has webgl/webGPU capabilities.`
  });

  // parameters are exported so that they can be edited outside this class.
  this.defineVariable({
    name: "webGPU",
    description: "Whether to use WebGL or WebGPU",
    type: VariableType.Boolean,
    value: false
  });

  this.defineVariable({
    name: "extrapolation",
    description: "The desired extrapolation value in milliseconds",
    type: VariableType.Integer,
    value: 0,
    range: {
      min: -1000,
      max: 10000,
      step: 5
    }
  });

  this.defineVariable({
    name: "zoomCoeff",
    description: "Zoom Coefficient", 
    type: VariableType.Number,
    value: 1.0,
    range: {
      min: 0,
      max: Infinity,
      step: 0.01
    }
  });

  
  this.defineVariable({
    name: "wheelZoomCoeff",
    description: "Defines how fast you zoom in/out with mouse wheel", 
    type: VariableType.Number,
    value: 1.2,
    range: {
      min: 1,
      max: 10,
      step: 0.01
    }
  });

  this.defineVariable({ // team_colors
    name: "showTeamColors",
    description: "Show team colors?", 
    type: VariableType.Boolean,
    value: true
  });
  
  this.defineVariable({ // show_avatars
    name: "showAvatars",
    description: "Show player avatars?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "showPlayerIds",
    description: "Show player ids?", 
    type: VariableType.Boolean,
    value: false
  });

  this.defineVariable({
    name: "resolutionScale",
    description: "Resolution Scale",
    type: VariableType.Number,
    value: 1,
    range: {
      min: 0,
      max: Infinity,
      step: 0.01
    }
  });

  this.defineVariable({
    name: "followPlayerId",
    description: "Id of the player that the camera will follow",
    type: VariableType.Integer,
    value: 0
  });

  this.defineVariable({
    name: "restrictCameraOrigin",
    description: "Restrict camera origin to view bounds?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "followMode",
    description: "Follow camera enabled?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({ // show_indicators
    name: "showChatIndicators",
    description: "Show Chat Indicators?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "showFPS",
    description: "Show FPS counter?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "showInputLag",
    description: "Show Input Lag counter?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "showNetGraph",
    description: "Show network stats (ping/jitter/packet loss) graph?",
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "drawBackground",
    description: "Draw Background?", 
    type: VariableType.Boolean,
    value: true
  });
    
  this.defineVariable({
    name: "squarePlayers",
    description: "Draw Players as squares?", 
    type: VariableType.Boolean,
    value: false
  });
  
  this.defineVariable({
    name: "currentPlayerDistinction",
    description: "Hide current player's name and draw halo around current player?", 
    type: VariableType.Boolean,
    value: true
  });

  this.defineVariable({
    name: "showInvisibleSegments",
    description: "Show invisible segments?", 
    type: VariableType.Boolean,
    value: false
  });

  this.defineVariable({
    name: "showVertices",
    description: "Show vertices?",
    type: VariableType.Boolean,
    value: false,
  });

  this.defineVariable({
    name: "generalLineWidth",
    description: "The line width of everything except discs and texts on screen.", 
    type: VariableType.Number,
    value: 3,
    range: {
      min: 0,
      max: 100,
      step: 0.01
    }
  });

  this.defineVariable({
    name: "discLineWidth",
    description: "The line width of discs.", 
    type: VariableType.Number,
    value: 4,
    range: {
      min: 0,
      max: 100,
      step: 0.01
    }
  });

  this.defineVariable({
    name: "displayMode",
    description: "Display mode (windowed, borderless, exclusive)",
    type: VariableType.String,
    value: 'windowed'
  });

  this.defineVariable({
    name: "resolution",
    description: "Game target resolution",
    type: VariableType.String,
    value: 'native'
  });

  this.defineVariable({
    name: "playerAvatarTexturePath",
    description: "texture path",
    value: null
  });

  var thisRenderer = this, { Point, Team, TeamColors } = Impl.Core;
  thisRenderer.bottomPaddingPx = 0;
  var defaultTeamColors = [new TeamColors(), new TeamColors(), new TeamColors()];
  defaultTeamColors[1].inner.push(15035990);
  defaultTeamColors[2].inner.push(5671397);

  // ── Avatar pictures ────────────────────────────────────────────────────────────
  // The player's own avatar (playerAvatarTexturePath) and the pictures client plugins give to other
  // players (playerAvatarProvider(playerId) -> URL). One entry per URL, shared by every disc that
  // shows it: its current frame is drawn into a square canvas used as the discs' fill texture, so an
  // animated GIF only redraws that canvas (no geometry is rebuilt). Unused entries are freed.
  const AVATAR_TEXTURE_SIZE = 128;                 // px of the square texture
  const AVATAR_FRAME_BUDGET = 64 * 1024 * 1024;    // bytes of decoded frames for one GIF
  const AVATAR_MAX_FRAMES = 1000;
  const AVATAR_MIN_SIDE = 24;                      // long GIFs are shrunk down to this, then cut
  const AVATAR_UNUSED_MS = 60000;
  var avatarEntries = new Map(); // url -> { status, frames: [{ bmp, start }], total, canvas, texture, frameIndex, usedAt, dead }

  function sniffImageType(b){
    if (!b || b.length < 12) return "";
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
    if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
    if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
    return "";
  }

  // Every frame of an animated picture, scaled to fit the texture (smaller for long GIFs, to stay
  // within the memory budget). null when it has a single frame or cannot be decoded this way.
  async function decodeAvatarFrames(bytes, type, isDead){
    if (typeof ImageDecoder === "undefined" || !type) return null;
    if (ImageDecoder.isTypeSupported && !(await ImageDecoder.isTypeSupported(type))) return null;
    const dec = new ImageDecoder({ data: bytes, type });
    const frames = [];
    try {
      await dec.tracks.ready;
      try { await dec.completed; } catch (_) {}
      const count = Math.min(dec.tracks.selectedTrack?.frameCount || 1, AVATAR_MAX_FRAMES);
      if (count < 2) return null;
      let total = 0, w = 0, h = 0;
      for (let i = 0; i < count && !isDead(); i++){
        const { image } = await dec.decode({ frameIndex: i });
        try {
          if (i === 0){
            const iw = image.displayWidth, ih = image.displayHeight;
            let k = Math.min(1, AVATAR_TEXTURE_SIZE / Math.max(iw, ih));
            if (count * iw * ih * k * k * 4 > AVATAR_FRAME_BUDGET)
              k = Math.max(Math.sqrt(AVATAR_FRAME_BUDGET / (count * iw * ih * 4)), Math.min(1, AVATAR_MIN_SIDE / Math.min(iw, ih)));
            w = Math.max(1, Math.round(iw * k));
            h = Math.max(1, Math.round(ih * k));
          }
          const bmp = await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
          let dur = (image.duration || 100000) / 1000; // microseconds -> ms
          if (dur < 20) dur = 100; // browsers play very short delays as 100 ms
          frames.push({ bmp, start: total });
          total += dur;
          if (w * h * 4 * frames.length > AVATAR_FRAME_BUDGET) break; // even the smallest size does not fit: play what fits
        } finally {
          image.close();
        }
      }
      if (frames.length < 2 || isDead()){
        frames.forEach(f => f.bmp.close());
        return null;
      }
      return { frames, total };
    } catch (e) {
      frames.forEach(f => f.bmp.close());
      throw e;
    } finally {
      try { dec.close(); } catch (_) {}
    }
  }

  async function loadAvatarEntry(entry, url){
    const response = await fetch(url);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const blob = await response.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const isDead = () => entry.dead;
    let decoded = null;
    try {
      decoded = await decodeAvatarFrames(bytes, sniffImageType(bytes), isDead);
    } catch (e) {
      console.warn("Avatar animation could not be decoded, showing its first frame", e);
    }
    if (!decoded){
      if (isDead()) return;
      const bmp = await createImageBitmap(blob);
      decoded = { frames: [{ bmp, start: 0 }], total: 0 };
    }
    if (isDead() || !PIXI){
      decoded.frames.forEach(f => f.bmp.close());
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_TEXTURE_SIZE;
    entry.frames = decoded.frames;
    entry.total = decoded.total;
    entry.canvas = canvas;
    entry.texture = PIXI.Texture.from(canvas);
    entry.texture.source.scaleMode = "linear";
    entry.texture.source.addressMode = "clamp-to-edge";
    drawAvatarFrame(entry, 0);
    entry.status = "ready";
  }

  // Draws a frame into the entry's canvas, cropped to a centered square (as "cover").
  function drawAvatarFrame(entry, index){
    const { bmp } = entry.frames[index];
    const ctx = entry.canvas.getContext("2d");
    const side = Math.min(bmp.width, bmp.height);
    ctx.clearRect(0, 0, AVATAR_TEXTURE_SIZE, AVATAR_TEXTURE_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, AVATAR_TEXTURE_SIZE, AVATAR_TEXTURE_SIZE);
    entry.frameIndex = index;
    entry.texture?.source.update();
  }

  // The entry of a URL, loading it the first time. Only "ready" entries have a texture.
  function getAvatarEntry(url){
    let entry = avatarEntries.get(url);
    if (!entry){
      entry = { status: "loading", frames: null, total: 0, canvas: null, texture: null, frameIndex: -1, usedAt: 0, dead: false };
      avatarEntries.set(url, entry);
      loadAvatarEntry(entry, url).catch((e) => {
        if (entry.dead) return;
        entry.status = "error";
        console.warn("Could not load the avatar picture " + String(url).slice(0, 80), e);
      });
    }
    return entry;
  }

  function disposeAvatarEntry(url){
    const entry = avatarEntries.get(url);
    if (!entry) return;
    avatarEntries.delete(url);
    entry.dead = true;
    entry.status = "error";
    entry.frames?.forEach(f => f.bmp.close());
    entry.frames = null;
    if (entry.texture && !entry.texture.destroyed) entry.texture.destroy(true);
    entry.texture = null;
    entry.canvas = null;
  }

  function disposeAllAvatarEntries(){
    [...avatarEntries.keys()].forEach(disposeAvatarEntry);
  }

  // The picture URL a player's disc shows: your own avatar, or one a plugin gave to that player.
  function avatarUrlFor(playerId){
    if (playerId === thisRenderer.followPlayerId && thisRenderer.playerAvatarTexturePath)
      return thisRenderer.playerAvatarTexturePath;
    try {
      return thisRenderer.playerAvatarProvider?.(playerId) || null;
    } catch (_) {
      return null;
    }
  }

  // Once per frame: advances animated pictures in use, frees the ones nobody showed for a while.
  function updateAvatarEntries(now){
    for (const [url, entry] of avatarEntries){
      if (now - entry.usedAt > AVATAR_UNUSED_MS){
        disposeAvatarEntry(url);
        continue;
      }
      if (entry.status !== "ready" || entry.frames.length < 2 || entry.usedAt !== now) continue;
      const t = now % entry.total, frames = entry.frames;
      let lo = 0, hi = frames.length - 1;
      while (lo < hi){
        const mid = (lo + hi + 1) >> 1;
        if (frames[mid].start <= t) lo = mid;
        else hi = mid - 1;
      }
      if (lo !== entry.frameIndex) drawAvatarFrame(entry, lo);
    }
  }

  // ── Disc textures given by plugins ─────────────────────────────────────────────
  // discTextureProvider(discId) -> null, { url } (a picture or GIF, loaded as avatars are) or
  // { paint(ctx, frame), size } (a canvas the plugin paints on every frame the disc is drawn).
  const PAINTED_UNUSED_MS = 1000;
  var paintedEntries = new Map(); // source -> { canvas, ctx, texture, usedAt, lastTime }

  function getPaintedEntry(source){
    let entry = paintedEntries.get(source);
    if (!entry){
      if (!PIXI) return null;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = source.size;
      const texture = PIXI.Texture.from(canvas);
      texture.source.scaleMode = "linear";
      texture.source.addressMode = "clamp-to-edge";
      entry = { canvas, ctx: canvas.getContext("2d"), texture, usedAt: 0, lastTime: null };
      paintedEntries.set(source, entry);
    }
    return entry;
  }

  // Lets the plugin paint the texture of this frame (once per frame, even if discs share it).
  function paintEntry(entry, source, disc, now){
    if (entry.usedAt === now) return;
    const dt = entry.lastTime == null ? 0 : now - entry.lastTime;
    entry.lastTime = now;
    entry.usedAt = now;
    const { ctx, canvas } = entry;
    const size = canvas.width;
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    try {
      source.paint(ctx, {
        size, dt, time: now, paused: gamePaused,
        disc: { x: disc.pos.x, y: disc.pos.y, radius: disc.radius, vx: disc.speed?.x ?? 0, vy: disc.speed?.y ?? 0 },
      });
    } catch (_) {}
    ctx.restore();
    entry.texture.source.update();
  }

  function disposePaintedEntry(source){
    const entry = paintedEntries.get(source);
    paintedEntries.delete(source);
    if (entry?.texture && !entry.texture.destroyed) entry.texture.destroy(true);
  }

  function updatePaintedEntries(now){
    for (const [source, entry] of paintedEntries)
      if (now - entry.usedAt > PAINTED_UNUSED_MS) disposePaintedEntry(source);
  }

  // The texture a plugin gave to a disc that is not a player, ready to draw, or null.
  function discTextureFor(id, disc, now){
    let source;
    try {
      source = thisRenderer.discTextureProvider?.(id);
    } catch (_) {
      return null;
    }
    if (!source) return null;
    if (typeof source.paint === "function"){
      const entry = getPaintedEntry(source);
      if (!entry) return null;
      paintEntry(entry, source, disc, now);
      return entry.texture;
    }
    if (source.url){
      const entry = getAvatarEntry(source.url);
      entry.usedAt = now;
      return entry.status === "ready" ? entry.texture : null; // its color until it loads
    }
    return null;
  }

  // language-related stuff

  const LanguageData = {
    "GB": [
      "Time is", "Up!", 
      "Red is", "Victorious!", 
      "Red", "Scores!", 
      "Blue is", "Victorious!", 
      "Blue", "Scores!", 
      "Game", "Paused" 
    ],
    "TR": [
      "Süre", "Doldu!", 
      "Kırmızı Takım", "Kazandı!", 
      "Kırmızı Takım", "Gol Attı!", 
      "Mavi Takım", "Kazandı!", 
      "Mavi Takım", "Gol Attı!", 
      "Oyun", "Durduruldu" 
    ],
    "PT": [
      "O tempo", "Acabou!",
      "O vermelho é", "Vitorioso!",
      "O vermelho", "Marca!",
      "O azul é", "Vitorioso!",
      "Pontuações", "Azuis!",
      "Jogo em", "Pausa"
    ],
    "ES": [
      "¡El tiempo ha", "Terminado!",
      "¡El red ha", "Ganado!",
      "¡Punto para el", "Red!",
      "¡El azul ha", "Ganado!",
      "¡Punto para el", "Blue!",
      "Juego en", "Pausa"
    ]
  };

  var scriptElem = null, rendererObj = null, stage = null, stage2 = null, stage3 = null, playerContainer = null, nameContainer = null, haloContainer = null, texture1 = null, texture2 = null, texture3 = null, texture4 = null, customDiscInfo = [], customJointInfo = [], customSegmentInfo = [], customHaloInfo = null, textInfo = {time: 0,queue: []}, locationIndicatorInfo = {}, chatIndicatorInfo = {}, pauseRect = null, fpsText = null, fpsFrameCount = 0, fpsLastSecond = 0, fpsDisplay = 0, inputLagText = null, lastProcessedInputTime = 0, inputLagRollingSum = 0, inputLagRollingCount = 0, netGraphGfx = null, netPingText = null, netLossText = null, netHistory = [], netMedianPing = 0, netMaxPingValue = 0, lastRenderTime = null, spf = null, scale = thisRenderer.zoomCoeff, origin = {x: 0, y: 0}, gamePaused = false, framesInFlight = 0, rendererLifecycleToken = 0, renderBlockedByGPU = false, forceImmediateRender = false;
  var maxFramesInFlight = 2;

  function redrawJoint({ gr, dx, dy, color }){
    gr.moveTo(0, 0);
    gr.lineTo(dx, dy);
    gr.stroke({
      color: color,
      width: thisRenderer.generalLineWidth,
      alignment: 0.5,
    });
  };

  // The color a disc that is not a player is drawn with: the one a client plugin gave it
  // (discColorProvider(discId) -> color or null, only on this screen), or its own.
  function discColorFor(id, disc){
    try {
      const color = thisRenderer.discColorProvider?.(id);
      if (color != null)
        return color;
    } catch (_) {}
    return disc.color;
  }

  // texture: one a plugin gave the disc (shared, never destroyed here), drawn instead of its color.
  function redrawDisc({gr, disc, color = disc.color, texture = null}){
    gr.clear();
    gr.circle(0, 0, disc.radius);
    const transparent = (color|0)==-1;
    if (texture)
      gr.fill({ texture, matrix: new PIXI.Matrix() });
    else if (!transparent){
      gr.setFillStyle(Utils.numberToColor(color));
      gr.fill();
    }
    gr.stroke();
  }

  // Adds the part of a circle (radius r, centered at 0,0) between x0 and x1 as one closed shape.
  // Drawing team stripes this way replaces the per-player mask: masks break Pixi's batching and
  // add stencil passes, which made crowded rooms (15v15) cost hundreds of extra draw calls per frame.
  function circleBandPath(gr, x0, x1, r){
    x0 = Math.max(x0, -r);
    x1 = Math.min(x1, r);
    if (x1 <= x0)
      return false;
    const h0 = Math.sqrt(Math.max(0, r*r - x0*x0)), h1 = Math.sqrt(Math.max(0, r*r - x1*x1));
    gr.moveTo(x0, -h0);
    gr.lineTo(x0, h0);
    gr.arc(0, 0, r, Math.atan2(h0, x0), Math.atan2(h1, x1), true); // lower arc, left to right
    gr.lineTo(x1, -h1);
    gr.arc(0, 0, r, Math.atan2(-h1, x1), Math.atan2(-h0, x0), true); // upper arc, right to left
    gr.closePath();
    return true;
  }

  // Square players still clip with a mask (the square stays axis-aligned while stripes rotate).
  function setDiscMask(discInfo, useMask){
    const { gr, mask } = discInfo;
    if (useMask){
      if (!mask.parent && gr.parent) gr.parent.addChildAt(mask, gr.parent.getChildIndex(gr) + 1);
      gr.mask = mask;
    } else {
      gr.mask = null;
      mask.parent?.removeChild(mask);
    }
  }

  // avatar: a "ready" avatar entry to fill the disc with, or null for the team colors.
  function redrawPlayerDisc(discInfo, teamColors, disc, avatar) {
    const gr = discInfo.gr;
    const mask = discInfo.mask;
    const size = disc.radius * 2;
    const half = disc.radius;
    const stepWidth = size / teamColors.inner.length;
    const overlap = Math.max(1, disc.radius * 0.125); // stripes overlap a bit so no seams show
    const square = thisRenderer.squarePlayers;
    let x = -half;
    gr.clear();
    mask.clear();
    if (square){
      mask.rect(-disc.radius,-disc.radius, 2*disc.radius, 2*disc.radius);
      mask.fill({ color: disc.color });
    }
    setDiscMask(discInfo, square);
    gr.rotation = (3.141592653589793*teamColors.angle)/128;
    if (avatar?.texture) {
      // The texture is shared with other discs and owned by its avatar entry: never destroyed here.
      gr.rotation = 0;
      if (square)
        gr.rect(x, -half, size, size);
      else
        gr.circle(0, 0, half);
      gr.fill({ texture: avatar.texture, matrix: new PIXI.Matrix() });
    } else
      for (var i=0; i<teamColors.inner.length; i++){
        gr.setFillStyle(Utils.numberToColor(teamColors.inner[i]));
        if (square)
          gr.rect(x, -half, stepWidth+overlap, size);
        else if (!circleBandPath(gr, x, x+stepWidth+overlap, half)){
          x+=stepWidth;
          continue;
        }
        gr.fill();
        x+=stepWidth;
      };
  };

  // Width of the name box for long names (same box the old name mask used).
  const NAME_BOX_WIDTH = 73;

  // Cuts a long name to the longest prefix that fits in the name box, instead of clipping it with a mask.
  function fitNameText(textObj, fullText){
    textObj.text = fullText;
    if (textObj.width <= NAME_BOX_WIDTH)
      return;
    let lo = 0, hi = fullText.length;
    while (lo < hi){
      const mid = (lo + hi + 1) >> 1;
      textObj.text = fullText.slice(0, mid);
      if (textObj.width <= NAME_BOX_WIDTH) lo = mid;
      else hi = mid - 1;
    }
    textObj.text = fullText.slice(0, lo);
  }

  // Lays out a player name under its disc. Decided from the text being shown (with "[id]" prefix,
  // renames, etc.), not just the name the disc was created with, so no name can overflow the box:
  // names that fit are centered; longer ones are left-aligned in the box and cut to fit.
  function layoutPlayerName(textObj, fullText, radius){
    textObj.text = fullText;
    if (textObj.width > NAME_BOX_WIDTH){
      textObj.anchor.set(0, 0.5);
      textObj.pivot.set(34, -radius * 1.65);
      fitNameText(textObj, fullText);
    } else {
      textObj.anchor.set(0.5);
      textObj.pivot.set(0, -radius * 1.65);
    }
  }

  // The avatar text only needs its circular clip mask when it is wider/taller than the disc.
  function updateAvatarClip(discInfo, radius){
    const { avatarText, avatarMask } = discInfo;
    const inner = 2 * (radius - 1);
    const needsClip = avatarText.text.length > 0 && (avatarText.width > inner || avatarText.height > inner);
    if (needsClip){
      if (!avatarMask.parent && avatarText.parent) avatarText.parent.addChildAt(avatarMask, avatarText.parent.getChildIndex(avatarText) + 1);
      avatarText.mask = avatarMask;
    } else {
      avatarText.mask = null;
      avatarMask.parent?.removeChild(avatarMask);
    }
  }

  function redrawHalo(){
    const grHalo = customHaloInfo.gr;
    grHalo.clear();
    if (thisRenderer.squarePlayers)
      grHalo.rect(-25, -25, 50, 50);
    else
      grHalo.circle(0, 0, 25);
    grHalo.stroke({
      color: 0xffffff,
      width: thisRenderer.generalLineWidth,
      alignment: 0.5,
      alpha: 0.3,
    });
  }

  // Reused every frame so the render loop does not allocate (less GC stutter).
  var viewportGeo = { viewWidth: 0, viewHeight: 0, topPadding: 0, bottomPadding: 0 };
  var locationIndicatorVals = { x: 0, y: 0, angle: 0 };

  function computeViewportGeometry(stadium, viewWidth, viewHeight, zoom){
    viewportGeo.viewWidth = viewWidth;
    viewportGeo.viewHeight = viewHeight;
    viewportGeo.topPadding = 50 / zoom;
    viewportGeo.bottomPadding = (thisRenderer.bottomPaddingPx / (thisRenderer.cssStretchFactor || 1)) / zoom;
    return viewportGeo;
  }

  function calculateLocationIndicatorValues(pos, geo) {
    var { viewWidth, viewHeight, topPadding, bottomPadding } = geo;
    viewWidth = 0.5*viewWidth-25;
    var viewHeightTop = 0.5*viewHeight-25 - topPadding;
    var viewHeightBottom = 0.5*viewHeight-25-bottomPadding;
    var deltaX = pos.x-origin.x;
    var deltaY = pos.y-origin.y;
    var x = origin.x+((deltaX>viewWidth) ? viewWidth : ((deltaX<-viewWidth) ? -viewWidth : deltaX));
    var y = origin.y+((deltaY>viewHeightBottom) ? viewHeightBottom : ((deltaY<-viewHeightTop) ? -viewHeightTop : deltaY));
    deltaX = pos.x-x;
    deltaY = pos.y-y;
    if (deltaX*deltaX+deltaY*deltaY<=900)
      return null;
    locationIndicatorVals.x = x;
    locationIndicatorVals.y = y;
    locationIndicatorVals.angle = Math.atan2(deltaY, deltaX);
    return locationIndicatorVals;
  }

  function _destroyDiscInfo(discInfo) {
    // Release mask effects while both the graphics and their masks are still alive.
    if (discInfo.gr) discInfo.gr.mask = null;
    if (discInfo.avatarText) discInfo.avatarText.mask = null;
    if (discInfo.playerNameText) discInfo.playerNameText.mask = null;

    discInfo.gr?.parent?.removeChild(discInfo.gr);
    discInfo.gr?.destroy();
    discInfo.mask?.parent?.removeChild(discInfo.mask);
    discInfo.mask?.destroy();
    discInfo.avatarText?.parent?.removeChild(discInfo.avatarText);
    discInfo.avatarText?.destroy();
    discInfo.avatarMask?.parent?.removeChild(discInfo.avatarMask);
    discInfo.avatarMask?.destroy();
    discInfo.playerNameText?.parent?.removeChild(discInfo.playerNameText);
    discInfo.playerNameText?.destroy();
    discInfo.playerStroke?.parent?.removeChild(discInfo.playerStroke);
    discInfo.playerStroke?.destroy();
  }

  function _removeDiscByPlayerId(playerId) {
    if (!customDiscInfo) return;
    const idx = customDiscInfo.findIndex(info => info && info.playerId === playerId);
    if (idx === -1) return;
    _destroyDiscInfo(customDiscInfo[idx]);
    customDiscInfo.splice(idx, 1);
  }

  function _addMissingDiscInfos(){
    if (!stage2 || !customDiscInfo || !thisRenderer.room?.state?.gameState) return;
    const discs = thisRenderer.room.state.gameState.physicsState.discs;
    for (let i = customDiscInfo.length; i < discs.length; i++){
      customDiscInfo[i] = _createDiscGraphics(discs[i]);
    }
  }

  function _addChatIndicatorForPlayer(playerId){
    if (!stage2 || chatIndicatorInfo[playerId]) return;
    const gr = new PIXI.Sprite(texture4);
    gr.anchor.set(0.5);
    gr.visible = false;
    stage2.addChild(gr);
    chatIndicatorInfo[playerId] = { gr, active: false };
  }

  function _removeChatIndicatorForPlayer(playerId){
    const info = chatIndicatorInfo[playerId];
    if (!info) return;
    info.gr?.parent?.removeChild(info.gr);
    info.gr?.destroy();
    delete chatIndicatorInfo[playerId];
  }

  function _addLocationIndicatorForPlayer(playerId, color) {
    if (!stage2 || locationIndicatorInfo[playerId]) return;
    const gr = new PIXI.Graphics();
    const gr1 = new PIXI.Graphics();
    gr1.x = 2; gr1.y = 2;
    gr1.moveTo(15, 0); gr1.lineTo(0, 7); gr1.lineTo(0, -7); gr1.closePath();
    gr1.fill({ color: "rgba(0,0,0,0.5)" });
    gr.addChild(gr1);
    const gr2 = new PIXI.Graphics();
    gr2.x = -2; gr2.y = -2;
    gr2.moveTo(15, 0); gr2.lineTo(0, 7); gr2.lineTo(0, -7); gr2.closePath();
    gr2.fill({ color: Utils.numberToColor(color) });
    gr.addChild(gr2);
    gr.visible = false; // la posición real la fija updateLocationIndicators en el próximo frame
    stage2.addChild(gr);
    locationIndicatorInfo[playerId] = gr;
  }

  function _removeLocationIndicatorForPlayer(playerId) {
    const gr = locationIndicatorInfo[playerId];
    if (!gr) return;
    gr.parent?.removeChild(gr);
    gr.destroy();
    delete locationIndicatorInfo[playerId];
  }

  function _createDiscGraphics(discObj) {
    const gr = new PIXI.Graphics();
    if (thisRenderer.squarePlayers)
      gr.rect(-discObj.radius, -discObj.radius, 2 * discObj.radius, 2 * discObj.radius);
    else
      gr.circle(0, 0, discObj.radius + 10);

    // Player discs get their colors or avatar picture from redrawPlayerDisc on the first update().
    const discTransparent = (discObj.color|0)==-1;
    if (!discTransparent)
      gr.fill({ color: Utils.numberToColor(discObj.color) });
    gr.stroke({
      color: 0x000000,
      width: thisRenderer.discLineWidth - 2,
      alignment: 0.5,
    });
    stage2.addChild(gr);

    let gr2 = null, avatarText = null, playerNameText = null, avatarMask, playerStroke;

    if (discObj.playerId !== null && discObj.playerId !== undefined) {
      gr2 = new PIXI.Graphics();
      if (thisRenderer.squarePlayers)
        gr2.rect(-discObj.radius, -discObj.radius, 2 * discObj.radius, 2 * discObj.radius);
      else
        gr2.circle(0, 0, discObj.radius + 11);
      gr2.fill({ color: Utils.numberToColor(discObj.color) });
      // gr2 is only used as a mask for square players; redrawPlayerDisc attaches it when needed.

      playerStroke = new PIXI.Graphics();
      if (thisRenderer.squarePlayers)
        playerStroke.rect(-discObj.radius, -discObj.radius, 2 * discObj.radius, 2 * discObj.radius);
      else
        playerStroke.circle(0, 0, discObj.radius + 11);

      avatarText = new PIXI.Text({
        text: "",
        style: {
          fontFamily: ["Arial Black", "Arial Bold", "Gadget", "sans-serif"],
          fontSize: 16,
          align: "center",
          fill: "#000000",
          fontWeight: "900"
        }
      });
      avatarText.resolution = 2;
      avatarText.anchor.set(0.5);
      avatarMask = new PIXI.Graphics();
      if (thisRenderer.squarePlayers)
        avatarMask.rect(-discObj.radius, -discObj.radius, 2*discObj.radius, 2*discObj.radius);
      else
        avatarMask.circle(0, 0, discObj.radius-1);
      avatarMask.fill({ color: 0xffffff });
      // avatarMask is attached by updateAvatarClip only when the avatar overflows the disc.

      const player = thisRenderer.room.getPlayer(discObj.playerId);
      playerNameText = new PIXI.Text({
        text: player.name,
        style: {
          fontFamily: ["sans-serif"],
          fontSize: 12,
          fill: "#ffffff",
          fontWeight: "100",
        }
      });
      playerNameText.resolution = 2;

      layoutPlayerName(playerNameText, player.name, discObj.radius);

      stage2.removeChild(gr);
      playerContainer.addChild(gr);
      nameContainer.addChild(playerNameText);
      playerContainer.addChild(avatarText);
      playerContainer.addChild(playerStroke);
    }
    // cache prop is an obj with general disc data, such as radius, etc.
    // teamCache prop is an obj with teams cache data, such as color, etc.
    return {
      gr, avatarText, avatarMask, playerNameText, mask: gr2,
      cache: null, teamCache: null,
      playerId: discObj.playerId ?? null,
      avatar: null, // the avatar entry the disc is filled with, if any
      playerStroke,
      isKicking: discObj.playerId ? thisRenderer.room.getPlayer(discObj.playerId).isKicking : null
    };
  }

  function regenerateNecessaryObjects({FillGradient, Matrix, Container, Graphics, Text, Sprite}, {players, gameState}){
    if (!gameState)
      return;

    if (stage) stage.destroy({ children: true });
    var {physicsState, stadium} = gameState;
    customDiscInfo = [];
    customJointInfo = [];
    customSegmentInfo = [];
    locationIndicatorInfo = {};
    chatIndicatorInfo = {};
    stage = new Container();
    stage.x = params.canvas.width/2;
    stage.y = params.canvas.height/2;
    // Render groups: stage2 (field + players) and stage3 (overlay) move with the camera every frame.
    // As plain containers, that forced Pixi to recompute and repack every child (all segments,
    // background, players) each frame. As render groups, moving them only updates one GPU transform,
    // and children that did not move are not touched.
    stage2 = new Container({ isRenderGroup: true });
    stage2.scale.set(scale, scale);
    stage2.x = -origin.x;
    stage2.y = -origin.y;
    stage.addChild(stage2);
    stage3 = new Container({ isRenderGroup: true });
    stage3.x = -origin.x;
    stage3.y = -origin.y;
    nameContainer = new Container();
    playerContainer = new Container();
    haloContainer = new Container();
    function initHalo(){
      const gr = new Graphics();
      if (thisRenderer.squarePlayers)
        gr.rect(-25, -25, 50, 50)
      else gr.circle(0, 0, 25);
      gr.stroke({
        color: 0xffffff,
        width: thisRenderer.generalLineWidth,
        alignment: 0.5,
        alpha: 0.3,
      });
      haloContainer.addChild(gr);
      stage2.addChild(haloContainer);
      customHaloInfo = {gr, haloContainer};
    }
    function initBackground(){
      const { bgType, bgWidth, bgHeight, bgColor, bgCornerRadius, bgKickOffRadius, bgGoalLine } = stadium, gr = new Graphics();
      rendererObj.background.color = bgColor;
      if (bgType==1){
        gr.x = -bgWidth;
        gr.y = -bgHeight;
        gr.roundRect(0, 0, 2*bgWidth, 2*bgHeight, bgCornerRadius);
        gr.fill({
          texture: texture1,
          matrix: new Matrix().scale(2, 2),
          textureSpace: 'global'
        });
        gr.stroke({
          color: 0xc7e6bd,
          width: thisRenderer.generalLineWidth,
          alignment: 0.5,
        });
        gr.moveTo(bgWidth, 0);
        gr.lineTo(bgWidth, 2*bgHeight);
        gr.stroke({
          color: 0xc7e6bd,
          width: thisRenderer.generalLineWidth,
          alignment: 0.5,
        });
        gr.beginPath();
        gr.arc(bgWidth, bgHeight, bgKickOffRadius, 0, 2*Math.PI);
        gr.stroke({
          color: 0xc7e6bd,
          width: thisRenderer.generalLineWidth,
          alignment: 0.5,
        });
      }
      else if (bgType==2){
        const safeHeight = Number.isFinite(bgHeight) && bgHeight > 0 ? bgHeight : 1;
        const gradientFill = new FillGradient(0, 0, 0, 2*bgHeight), h = Math.max(1, Math.floor((safeHeight*2)/15))
        for (var i=0; i<=2*h; i++)
          gradientFill.addColorStop((i+1-((i+1)%2))/(2*h), i%4<2 ? 0x6d6d6d : 0xe9cc6e);
        gr.x = -10000
        gr.y = -10000
        gr.rect(0, 0, 20000, 20000);
        gr.fill({
          texture: texture3,
          matrix: new Matrix().scale(2, 2),
          textureSpace: 'global'
        });
        const gr2 = new Graphics();
        gr2.x = 10000-bgWidth;
        gr2.y = 10000-bgHeight;
        gr2.roundRect(0, 0, 2*bgWidth, 2*bgHeight, bgCornerRadius);
        gr2.fill({
          texture: texture2,
          matrix: new Matrix().scale(2, 2),
          textureSpace: 'global'
        });
        gr2.stroke({
          color: 0xe9cc6e,
          width: thisRenderer.generalLineWidth,
          alignment: 0.5,
        });

        //gr2.lineStyle(1,0xe9cc6e,1);
        gr2.moveTo(bgWidth, 8);
        gr2.lineTo(bgWidth, 2*bgHeight); // gr2.dashLineTo(bgWidth, 2*bgHeight, 15, 15);
        gr2.stroke({
          //color: 0xe9cc6e,
          fill: gradientFill,
          width: thisRenderer.generalLineWidth, // maybe 2
          alignment: 0.5,
        });
        var delta = bgWidth-bgGoalLine;
        if (bgGoalLine<bgCornerRadius)
          delta=0;
        var drawKickOff = function(color, x, ccw){
          gr2.beginPath();
          gr2.arc(bgWidth, bgHeight, bgKickOffRadius, -Math.PI/2, Math.PI/2, ccw);
          if (x!=0){
            gr2.moveTo(x+bgWidth, 0);
            gr2.lineTo(x+bgWidth, 2*bgHeight);
          }
          gr2.stroke({
            color: color,
            width: thisRenderer.generalLineWidth,
            alignment: 0.5,
          });
        };
        drawKickOff("#85ACF3", delta, false);
        drawKickOff("#E18977", -delta, true);
        gr.addChild(gr2);
      }
      stage2.addChild(gr);
    }
    function initVertex(vertexObj){
      const gr = new Graphics();
      gr.stroke({
        color: 0x000000,
        width: thisRenderer.generalLineWidth,
        alignment: 0.5,
      });
      gr.beginFill(0xff44ff);
      gr.circle(0, 0, 4);
      gr.endFill();
      gr.x = vertexObj.pos.x;
      gr.y = vertexObj.pos.y;
      stage2.addChild(gr);
    }
    function initSegment(segmentObj, id){
      if (!segmentObj.vis && !thisRenderer.showInvisibleSegments) return;
      const { x: x0, y: y0 } = physicsState.vertices[segmentObj.v0.id].pos;
      const { x: x1, y: y1 } = physicsState.vertices[segmentObj.v1.id].pos;
      const gr = new Graphics();
      const segmentTransparent = (segmentObj.color|0)==-1;
      if (!segmentObj.arcCenter){
        gr.moveTo(0, 0);
        gr.lineTo(x1-x0, y1-y0);
        if (!segmentTransparent)
          gr.stroke({
            color: segmentObj.color,
            width: thisRenderer.generalLineWidth,
            alignment: 0.5,
          });
        gr.x = x0;
        gr.y = y0;
      }
      else{
        var { x: cx, y: cy } = segmentObj.arcCenter;
        gr.arc(0, 0, segmentObj.arcRadius, Math.atan2(y0-cy, x0-cx), Math.atan2(y1-cy, x1-cx));
        if (!segmentTransparent)
          gr.stroke({
            color: segmentObj.color,
            width: thisRenderer.generalLineWidth,
            alignment: 0.5,
          });
        gr.x = cx;
        gr.y = cy;
      }
      stage2.addChild(gr);
      customSegmentInfo[id] = {gr, cache:null};
    }
    function initDisc(discObj, id){
      customDiscInfo[id] = _createDiscGraphics(discObj);
    }
    function initJoint(jointObj, id){
      if (jointObj.color==-1)
        return;
      const { x: x0, y: y0 } = physicsState.discs[jointObj.d0].pos;
      const { x: x1, y: y1 } = physicsState.discs[jointObj.d1].pos;
      const gr = new Graphics();
      var info = customJointInfo[id] = {
        dx: x1-x0,
        dy: y1-y0,
        gr,
        color: jointObj.color,
      };
      redrawJoint(info);
      gr.x = x0;
      gr.y = y0;
      stage2.addChild(gr);
    }

    function Animator(values){ // Ib
      this.values = values.slice(); // Yb
    }
    Animator.prototype = {
      eval: function(x){
        var idx = this.values.length-1;
        if (x<=this.values[0])
          return this.values[1];
        if (x>=this.values[idx])
          return this.values[idx-2];
        var min = 0, max = (max/5)|0;
        do {
          var cur = (max+min)>>>1;
          if (x>this.values[5*cur])
            min = cur+1;
          else
            max = cur-1;
        } while (min<=max);
        var idx2 = 5*max, idx3 = this.values[idx2];
        var X = (x-idx3)/(this.values[idx2+5]-idx3), sqrX = X*X, cubeX = sqrX*X;
        return (2*cubeX-3*sqrX+1)*this.values[idx2+1]+(cubeX-2*sqrX+X)*this.values[idx2+2]+(-2*cubeX+3*sqrX)*this.values[idx2+3]+(cubeX-sqrX)*this.values[idx2+4];
      }
    }
    function CanvasText(lines, color){ // R
      var arr = [];
      for (var i=0;i<lines.length;i++){
        var line = new Graphics();
        var text1 = new Text({
          text: lines[i],
          style: {
            fontFamily: ["Arial Black", "Arial Bold", "Gadget", "sans-serif"],
            fontSize: 70,
            align: "center",
            fill: "#000000",
            fontWeight: "bold"
          }
        });
        text1.anchor.set(0.5);
        text1.x=7;
        text1.y=7;
        line.addChild(text1);
        var text2 = new Text({
          text: lines[i],
          style: {
            fontFamily: ["Arial Black", "Arial Bold", "Gadget", "sans-serif"],
            fontSize: 70,
            align: "center",
            fill: Utils.numberToColor(color),
            fontWeight: "bold"
          }
        });
        text2.anchor.set(0.5);
        text2.x=0;
        text2.y=0;
        line.addChild(text2);
        arr.push(line);
      }
      this.arr = arr; // We
    }
    CanvasText.alphaAnimator = new Animator([0, 0, 2, 1, 0, 0.35, 1, 0, 1, 0, 0.7, 1, 0, 0, 0, 1]); // jn
    CanvasText.coordAnimator = new Animator([0, -1, 3, 0, 0, 0.35, 0, 0, 0, 0, 0.65, 0, 0, 1, 3, 1]); // kn
    CanvasText.prototype = {
      calculateTime: function(){ // zo
        return 2.31+0.1155*(this.arr.length-1);
      },
      updateInStage: function(coeff){
        var coeff1 = coeff / 2.31;
        this.arr.forEach((x, i)=>{
          var coeff2 = coeff1-0.05*i, width = ((0!=(i&1)) ? -1 : 1)*180*CanvasText.coordAnimator.eval(coeff2);
          x.alpha = CanvasText.alphaAnimator.eval(coeff2);
          x.x = origin.x+ width//*-0.5*canvas.width*/;
          x.y = origin.y + 35*(1-this.arr.length)+70*i/*-0.5*canvas.height*/;
          stage3.addChild(x);
        });
      },
      renderStatic: function() {
        this.arr.forEach((x,i)=>{
          x.x= origin.x + 0;/*-0.5 * canvas.width*/
          x.y= origin.y + 35 * (1 - this.arr.length) + 70 * i;/*- 0.5 * canvas.height*/
          stage3.addChild(x);
        })
      },
      removeFromStage: function(){
        this.arr.forEach((x)=>{
          stage3.removeChild(x);
        });
      },
      destroy: function(){
        this.arr.forEach((x) => {
          x.destroy({ children: true, texture: true });
        });
        this.arr = [];
      }
    }
    function initTexts(){
      if (textInfo) {
        ['timeUp', 'redVictory', 'redScore', 'blueVictory', 'blueScore', 'gamePause'].forEach(key => {
          textInfo[key]?.destroy?.();
        });
      }
      const TextMap = LanguageData[Language.current?.abbr||"GB"];
      textInfo = {
        time: 0, // xc
        queue: [], // ab
        timeUp: new CanvasText([TextMap[0], TextMap[1]], 16777215), // Ar // ["Time is", "Up!"]
        redVictory: new CanvasText([TextMap[2], TextMap[3]], 15035990), // Gq // ["Red is", "Victorious!"]
        redScore: new CanvasText([TextMap[4], TextMap[5]], 15035990), // Fq // ["Red", "Scores!"]
        blueVictory: new CanvasText([TextMap[6], TextMap[7]], 625603), // Cn // ["Blue is", "Victorious!"]
        blueScore: new CanvasText([TextMap[8], TextMap[9]], 625603), // Bn // ["Blue", "Scores!"]
        gamePause: new CanvasText([TextMap[10], TextMap[11]], 16777215) // eq // ["Game", "Paused"]
      };
    }
    function initPauseRect(){
      const gr = new Graphics();
      gr.rect(-0.5, 0, 1, 20);
      gr.fill({color: "white"});
      gr.x = 0;
      gr.y = 0;
      gr.visible = false;
      pauseRect = gr;
      stage3.addChild(gr);
    }
    function initLocationIndicator(id, pos, color, viewWidth, viewHeight){ // nk
      var vals = calculateLocationIndicatorValues(pos, viewWidth, viewHeight);
      const gr = new Graphics();
      const gr1 = new Graphics();
      gr1.x = 2;
      gr1.y = 2;
      gr1.moveTo(15, 0);
      gr1.lineTo(0, 7);
      gr1.lineTo(0, -7);
      gr1.closePath();
      gr1.fill({
        color: "rgba(0,0,0,0.5)"
      });
      gr.addChild(gr1);
      const gr2 = new Graphics();
      gr2.x = -2;
      gr2.y = -2;
      gr2.moveTo(15, 0);
      gr2.lineTo(0, 7);
      gr2.lineTo(0, -7);
      gr2.closePath();
      gr2.fill({
        color: Utils.numberToColor(color)
      });
      gr.addChild(gr2);
      gr.arrowColor = color;
      stage2.addChild(gr);
      if (vals){
        gr.x = vals.x;
        gr.y = vals.y;
        gr.rotation = vals.angle;
        gr.visible = true;
      } else {
        gr.visible = false;
      }
      locationIndicatorInfo[id] = gr;
    }
    function initLocationIndicators(){ // Lq
      var ballDisc = physicsState.discs[0];
      var viewWidth = 0;
      var viewHeight = 0;
      initLocationIndicator("ball", ballDisc.pos, discColorFor(0, ballDisc), viewWidth, viewHeight);
      players.forEach((player)=>(player.disc && initLocationIndicator(player.id, player.disc.pos, player.team.color, viewWidth, viewHeight)));
    }
    function initChatIndicators(){
      players.forEach((player)=>{
        var gr = new Sprite(texture4);
        gr.anchor.set(0.5);
        gr.visible = false;
        stage2.addChild(gr);
        chatIndicatorInfo[player.id] = {
          gr,
          active: false,
        };
      });
    };
    function initFPSCounter(){
      fpsText = new Text({
        text: "FPS: 60",
        style: {
          fontFamily: ["sans-serif"],
          fontSize: 16,
          fill: "#00FF00",
          fontWeight: "bold",
          stroke: { color: 0x000000, width: 3 }
        }
      });
      fpsText.x = -params.canvas.width/2 + 20;
      fpsText.y = -params.canvas.height/2 + 20;
      fpsText.visible = thisRenderer.showFPS && !hudHidden;
      stage.addChild(fpsText);

      inputLagText = new Text({
        text: "Input Lag: 0.00ms",
        style: {
          fontFamily: ["sans-serif"],
          fontSize: 16,
          fill: "#FFFF00",
          fontWeight: "bold",
          stroke: { color: 0x000000, width: 3 }
        }
      });
      inputLagText.x = -params.canvas.width/2 + 20;
      inputLagText.y = -params.canvas.height/2 + 40;
      inputLagText.visible = thisRenderer.showInputLag && !hudHidden;
      stage.addChild(inputLagText);

      var netGraphVisible = thisRenderer.showNetGraph && !thisRenderer.room?.isHost && !hudHidden;

      netPingText = new Text({
        text: "Ping: -- ms",
        style: {
          fontFamily: ["sans-serif"],
          fontSize: 16,
          fill: "#00FFFF",
          fontWeight: "bold",
          stroke: { color: 0x000000, width: 3 }
        }
      });
      netPingText.x = -params.canvas.width/2 + 20;
      netPingText.y =- params.canvas.height/2 + 60;
      netPingText.visible = netGraphVisible;
      stage.addChild(netPingText);

      netGraphGfx = new Graphics();
      netGraphGfx.x = -params.canvas.width/2 + 20;
      netGraphGfx.y = -params.canvas.height/2 + 80;
      netGraphGfx.visible = netGraphVisible;
      stage.addChild(netGraphGfx);

      netLossText = new Text({
        text: "Packet Loss: 0%",
        style: {
          fontFamily: ["sans-serif"],
          fontSize: 14,
          fill: "#ff5555",
          fontWeight: "bold",
          stroke: { color: 0x000000, width: 3 }
        }
      });
      netLossText.x = -params.canvas.width/2 + 20;
      netLossText.y = -params.canvas.height/2 + 124;
      netLossText.visible = false;
      stage.addChild(netLossText);

      refreshNetHud();
    }
    thisRenderer.drawBackground && initBackground();
    thisRenderer.showVertices && physicsState.vertices.forEach(initVertex);
    physicsState.segments.forEach(initSegment);
    stage2.addChild(nameContainer);
    stage2.addChild(playerContainer);
    initHalo();
    physicsState.discs.forEach(initDisc);
    physicsState.joints.forEach(initJoint);
    initPauseRect();
    initChatIndicators();
    initTexts();
    initLocationIndicators();
    initFPSCounter();
    stage.addChild(stage3);
    lastRenderTime = window.performance.now();
  }

  function _regenerateNecessaryObjects(){
    thisRenderer.room && (typeof PIXI!="undefined") && regenerateNecessaryObjects(PIXI, thisRenderer.room);
  }

  function updateLocationIndicator(id, disc, geo){
    var gr = locationIndicatorInfo[id];
    if (!gr)
      return;
    var vals = disc && calculateLocationIndicatorValues(disc.pos, geo);
    if (vals){
      gr.x = vals.x;
      gr.y = vals.y;
      gr.rotation = vals.angle;
      gr.visible = true;
    }
    else
      gr.visible = false;
  }

  // The ball's arrow follows a color a plugin gives the ball after the arrow was made.
  function recolorBallIndicator(ballDisc){
    const gr = locationIndicatorInfo?.ball, arrow = gr?.children[1];
    if (!ballDisc || !arrow)
      return;
    const color = discColorFor(0, ballDisc);
    if (gr.arrowColor === color)
      return;
    gr.arrowColor = color;
    arrow.clear();
    arrow.moveTo(15, 0);
    arrow.lineTo(0, 7);
    arrow.lineTo(0, -7);
    arrow.closePath();
    arrow.fill({ color: Utils.numberToColor(color) });
  }

  function updateLocationIndicators(roomState, geo){
    recolorBallIndicator(roomState.gameState.physicsState.discs[0]);
    updateLocationIndicator("ball", roomState.gameState.physicsState.discs[0], geo);
    const players = roomState.players;
    for (let i = 0; i < players.length; i++)
      updateLocationIndicator(players[i].id, players[i].disc, geo);
  }

  function addText(textObj){
    textInfo.queue.push(textObj);
  }

  function resetTexts(){
    textInfo.queue = [];
    textInfo.time = 0;
  }

  function updateText(deltaTime){
    if (!textInfo)
      return;
    var {queue} = textInfo;
    if (queue.length==0)
      return;
    textInfo.time += deltaTime;
    if (textInfo.time<=queue[0].calculateTime())
      return;
    textInfo.time = 0;
    queue[0].removeFromStage();
    queue.shift();
  }

  function renderText(){
    if (textInfo.queue.length==0)
      return;
    textInfo.queue[0].updateInStage(textInfo.time);
  }
  
  function updateCameraOrigin(gameState, followDisc, geo, deltaTime){
    var stadium = gameState.stadium;
    var viewWidth = geo.viewWidth, viewHeight = geo.viewHeight;
    var topPadding = geo.topPadding, bottomPadding = geo.bottomPadding;
    if (thisRenderer.followMode){
      var x, y, pos;
      if (followDisc && stadium.cameraFollow==1){
        pos = followDisc.pos; // player's position
        x = pos.x;
        y = pos.y-(bottomPadding-topPadding)/2;
      }
      else{
        pos = gameState.physicsState.discs[0].pos; // ball's position
        x = pos.x;
        y = pos.y;
        if (followDisc){
          var playerPos = followDisc.pos;
          x = 0.5*(x+playerPos.x);
          y = 0.5*(y+playerPos.y);
          y -= (bottomPadding - topPadding) / 2;
          var w = 0.5*viewWidth;
          var h = 0.5*viewHeight;
          var minX = playerPos.x-w+50;
          var minY = playerPos.y-h+50 + bottomPadding;
          var maxX = playerPos.x+w-50;
          var maxY = playerPos.y+h-50-topPadding;
          x = x > maxX ? maxX : x < minX ? minX : x;
          y = y > maxY ? maxY : y < minY ? minY : y;
        }
      }
      var t = 60*deltaTime;
      if (t>1)
        t = 1;
      t *= 0.04;
      var x0 = origin.x;
      var y0 = origin.y;
      origin.x = x0+(x-x0)*t;
      origin.y = y0+(y-y0)*t;
    }
    if (thisRenderer.restrictCameraOrigin){
      if (viewWidth>2*stadium.width)
        origin.x = 0;
      else if (origin.x+0.5*viewWidth>stadium.width)
        origin.x = stadium.width-0.5*viewWidth;
      else if (origin.x-0.5*viewWidth<-stadium.width)
        origin.x = -stadium.width+0.5*viewWidth;
      if (viewHeight - topPadding - bottomPadding > 2 * stadium.height)
          origin.y = (bottomPadding - topPadding) / 2;
      else if (origin.y+0.5*viewHeight-bottomPadding>stadium.height)
          origin.y = stadium.height-0.5*viewHeight+bottomPadding;
      else if (origin.y-0.5*viewHeight + topPadding <-stadium.height)
          origin.y = -stadium.height+0.5*viewHeight - topPadding;
    }
    // fix all possible camera bugs
    if (Number.isNaN(origin.x))
      origin.x = 0;
    if (Number.isNaN(origin.y))
      origin.y = 0;
    stage2.x = -origin.x*scale;
    stage2.y = -origin.y*scale;
    stage3.x = -origin.x;
    stage3.y = -origin.y;
  }

  // Mutate the cache in place instead of allocating a new object per disc per frame.
  function setDiscCache(discInfo, disc, color = disc.color, texture = null){
    const cache = discInfo.cache || (discInfo.cache = { color: 0, radius: 0, texture: null });
    cache.color = color;
    cache.texture = texture;
    cache.radius = disc.radius;
  }

  function update(roomState, geo){
    const { discs, joints, segments } = roomState.gameState.physicsState;
    if (!customDiscInfo)
      return;

    const {
      showTeamColors, showAvatars, showPlayerIds, currentPlayerDistinction,
      followPlayerId, showChatIndicators, squarePlayers, discLineWidth,
      generalLineWidth
    } = thisRenderer;
    const frameNow = performance.now();

    updateLocationIndicators(roomState, geo);
    updateGamePaused(roomState.gameState);

    segments.forEach((segment, id)=>{
      if (!segment.vis)
        return;
      const segInfo = customSegmentInfo[id];
      const gr = segInfo.gr;
      const pos1 = segment.v0.pos, pos2 = segment.v1.pos;
      const segmentTransparent = (segment.color|0)==-1;
      if (0*segment.curveF!=0){
        const dx = pos2.x-pos1.x, dy = pos2.y-pos1.y;
        if (dx!=gr.dx || dy!=gr.dy){
          gr.dx = dx;
          gr.dy = dy;
          gr.clear();
          gr.moveTo(0, 0);
          gr.lineTo(dx, dy);
          if (!segmentTransparent)
            gr.stroke({
              color: segment.color,
              width: generalLineWidth,
              alignment: 0.5,
            });
        }
        gr.x = pos1.x;
        gr.y = pos1.y;
      }
      else{
        const center = segment.arcCenter;
        const deltaX = pos1.x-center.x, deltaY = pos1.y-center.y;
        if (!segInfo.cache || segInfo.cache.deltaX!== deltaX || segInfo.cache.deltaY!==deltaY) {
          gr.clear();
          gr.arc(0, 0, Math.sqrt(deltaX*deltaX+deltaY*deltaY), Math.atan2(deltaY, deltaX), Math.atan2(pos2.y-center.y, pos2.x-center.x));
          if (!segmentTransparent)
            gr.stroke({
              color: segment.color,
              width: generalLineWidth,
              alignment: 0.5,
            });
          segInfo.cache = {deltaX, deltaY};
        }
        gr.x = center.x;
        gr.y = center.y;
      }
    });

    discs.forEach((disc, id)=>{
      const { pos } = disc;
      let discInfo = customDiscInfo[id];
      if (!discInfo)
        return;
      // customDiscInfo is indexed by disc index, but the game can reorder discs (e.g. a player
      // changing team mid-game gets their disc removed and re-appended). If this slot now holds
      // another player's disc, rebuild its graphics so nothing (like the avatar texture) leaks over.
      if (discInfo.playerId !== (disc.playerId ?? null)){
        _destroyDiscInfo(discInfo);
        discInfo = customDiscInfo[id] = _createDiscGraphics(disc);
      }
      const gr = discInfo.gr;
      gr.x = pos.x;
      gr.y = pos.y;

      if (disc.playerId==null){
        const color = discColorFor(id, disc);
        const texture = discTextureFor(id, disc, frameNow);
        const cache = discInfo.cache;
        if (!cache || cache.color !== color || cache.radius !== disc.radius || cache.texture !== texture){
          redrawDisc({gr, disc, color, texture});
        }
        setDiscCache(discInfo, disc, color, texture);
        return;
      }

      const player = roomState.getPlayer(disc.playerId);
      const { mask, playerStroke, avatarMask, avatarText, playerNameText, cache } = discInfo;
      const radiusChanged = cache?.radius !== disc.radius;

      mask.x = pos.x;
      mask.y = pos.y;
      playerStroke.x = pos.x;
      playerStroke.y = pos.y;
      avatarMask.x = pos.x;
      avatarMask.y = pos.y;

      const teamColors = showTeamColors ? roomState.teamColors[player.team.id] : defaultTeamColors[player.team.id];

      const avatarUrl = avatarUrlFor(player.id);
      let avatar = avatarUrl ? getAvatarEntry(avatarUrl) : null;
      if (avatar) avatar.usedAt = frameNow;
      if (avatar?.status !== "ready") avatar = null; // still loading or failed: team colors for now
      const usingTexture = !!avatar;
      if (!usingTexture){
        const avatarStr = showAvatars ? (player.avatar || player.avatarNumber) : player.avatarNumber;
        const textCache = discInfo.textCache || (discInfo.textCache = {});
        if (textCache.avatar !== avatarStr || textCache.avatarColor !== teamColors.text || radiusChanged) {
          avatarText.text = avatarStr;
          avatarText.style.fill = teamColors.text;
          avatarText.style.fontSize = disc.radius+1;
          textCache.avatar = avatarStr;
          textCache.avatarColor = teamColors.text;
          updateAvatarClip(discInfo, disc.radius);
        }
        avatarText.x = pos.x;
        avatarText.y = pos.y;
      }
      // Empty text is not drawn either; its mask must also become inactive.
      const avatarVisible = !usingTexture && avatarText.text.length > 0;
      if (avatarText.visible !== avatarVisible) avatarText.visible = avatarVisible;
      if (avatarMask.visible !== avatarVisible) avatarMask.visible = avatarVisible;

      if (!currentPlayerDistinction || player.id !== followPlayerId) {
        const nameStr = showPlayerIds ? `[${player.id}] ${player.name}` : player.name;
        const textCache = discInfo.textCache || (discInfo.textCache = {});
        if (textCache.name !== nameStr || radiusChanged) {
          layoutPlayerName(playerNameText, nameStr, disc.radius);
          textCache.name = nameStr;
        }
        playerNameText.x = pos.x;
        playerNameText.y = pos.y;
      } else {
        const textCache = discInfo.textCache || (discInfo.textCache = {});
        if (textCache.name !== "") {
          playerNameText.text = "";
          textCache.name = "";
        }
      }
      const nameVisible = playerNameText.text.length > 0;
      if (playerNameText.visible !== nameVisible) playerNameText.visible = nameVisible;

      const chatIndicator = chatIndicatorInfo[player.id];
      if (chatIndicator.active && showChatIndicators){
        chatIndicator.gr.x = pos.x;
        chatIndicator.gr.y = pos.y-25;
        chatIndicator.gr.visible = true;
      } else {
        chatIndicator.gr.visible = false;
      }

      if (!discInfo.teamCache || discInfo.isKicking !== player.isKicking || radiusChanged) {
        const strokeGr = playerStroke;
        strokeGr.clear();
        if (squarePlayers) {
          strokeGr.rect(-disc.radius, -disc.radius, 2 * disc.radius, 2 * disc.radius);
        } else {
          strokeGr.circle(0, 0, disc.radius);
        }
        strokeGr.stroke({
          width: discLineWidth-2,
          color: player.isKicking ? 0xffffff : 0x000000
        });
        discInfo.isKicking = player.isKicking;
      }

      if (!discInfo.teamCache || discInfo.teamCache.teamId !== player.team.id || discInfo.teamCache.colors !== teamColors.inner || radiusChanged || discInfo.avatar !== avatar){
        redrawPlayerDisc(discInfo, teamColors, disc, avatar);
        discInfo.teamCache = {
          teamId: player.team.id,
          colors: teamColors.inner
        };
        discInfo.avatar = avatar;
      }

      setDiscCache(discInfo, disc);
    });

    // Discs removed without a leave/team event would leave their graphics frozen on the field.
    while (customDiscInfo.length > discs.length)
      _destroyDiscInfo(customDiscInfo.pop());

    updateAvatarEntries(frameNow);
    updatePaintedEntries(frameNow);

    joints.forEach((joint, id)=>{
      const jointInfo = customJointInfo[id];
      if (!jointInfo)
        return;
      const { gr, dx, dy } = jointInfo;
      const { x: x0, y: y0 } = discs[joint.d0].pos;
      const { x: x1, y: y1 } = discs[joint.d1].pos;
      const _dx = x1-x0, _dy = y1-y0;
      if (_dx!=dx || _dy!=dy){
        jointInfo.dx = _dx;
        jointInfo.dy = _dy;
        gr.clear();
        redrawJoint(jointInfo);
      }
      gr.x = x0;
      gr.y = y0;
    });

    updateHalo(roomState);
  }

  function updateGamePaused(gameState) {
    var paused = gameState.pauseGameTickCounter>0;
    setGamePaused(paused);
    if (!paused) {
      pauseRect.visible = false;
      return;
    }
    if (gameState.pauseGameTickCounter!=120) {
      pauseRect.visible = true;
      pauseRect.x = origin.x;
      pauseRect.y = origin.y + 100;
      pauseRect.scale.x = (gameState.pauseGameTickCounter/120)*200;
      pauseRect.scale.y = 1;
    } else {
      pauseRect.visible = false;
    }
    textInfo.gamePause.renderStatic();
  }

  function setGamePaused(pauseState) { // lr
    if (pauseState==gamePaused)
      return;
    if (!pauseState) {
      textInfo.gamePause.removeFromStage();
      pauseRect.visible = false;
    }
    params.canvas.style.filter = pauseState ? "grayscale(70%)" : "";
    gamePaused = pauseState;
  }


  var needsRecenter = false;

  // The parent's size is cached and refreshed by a ResizeObserver. Calling
  // getBoundingClientRect() every frame forced a synchronous layout whenever React had
  // touched the DOM (chat, player list...), which caused random frame-time spikes.
  var parentSizeEl = null, parentSizeObserver = null, cachedParentWidth = 0, cachedParentHeight = 0;
  var canvasDims = { width: 0, height: 0 };

  function _readParentSize(){
    var rect = parentSizeEl.getBoundingClientRect();
    cachedParentWidth = Math.round(rect.width);
    cachedParentHeight = Math.round(rect.height);
  }

  function _trackParentSize(el){
    if (el === parentSizeEl)
      return;
    parentSizeObserver?.disconnect();
    parentSizeEl = el;
    _readParentSize();
    parentSizeObserver = new ResizeObserver(function(){
      if (parentSizeEl) _readParentSize(); // layout is already clean inside RO callbacks
    });
    parentSizeObserver.observe(el);
  }

  function _untrackParentSize(){
    parentSizeObserver?.disconnect();
    parentSizeObserver = null;
    parentSizeEl = null;
  }

  function resizeCanvas(){
    var { canvas } = params;
    if (!canvas.parentElement){
      canvasDims.width = rendererObj.width;
      canvasDims.height = rendererObj.height;
      return canvasDims;
    }

    _trackParentSize(canvas.parentElement);
    var parentWidth = cachedParentWidth;
    var parentHeight = cachedParentHeight;

    var logicalWidth = parentWidth;
    var logicalHeight = parentHeight;

    // A target resolution is drawn and then stretched to fill the screen. On desktop that is the
    // borderless display mode; without an NW.js window (Android) it is the only way to use one.
    const isDesktopWindow = typeof window.nw !== 'undefined';
    const isStretched = isDesktopWindow ? thisRenderer.displayMode === 'borderless' : true;
    const targetRes = thisRenderer.resolution;

    if (isStretched && targetRes && targetRes !== 'native' && targetRes !== 'custom') {
      const parts = targetRes.split('x');
      const w = Number(parts[0]), h = Number(parts[1]);
      if (!isNaN(w) && !isNaN(h) && w > 0 && h > 0) {
        logicalWidth = w;
        logicalHeight = h;
      }
    }
    thisRenderer.cssStretchFactor = parentHeight / logicalHeight;

    var expectedResolution = window.devicePixelRatio * thisRenderer.resolutionScale;
    // Off the desktop, never draw more pixels than the screen shows: a phone asked for 1920x1080
    // would otherwise render 1920x1080 × devicePixelRatio and drop to a few FPS.
    if (!isDesktopWindow) {
      expectedResolution *= Math.min(1, parentWidth / logicalWidth, parentHeight / logicalHeight);
    }
    var expectedPhysicalWidth = Math.round(logicalWidth * expectedResolution);
    var expectedPhysicalHeight = Math.round(logicalHeight * expectedResolution);
    
    if (needsRecenter || Math.abs(rendererObj.resolution - expectedResolution) > 0.001 || rendererObj.width !== expectedPhysicalWidth || rendererObj.height !== expectedPhysicalHeight){
      const changed = rendererObj.width !== expectedPhysicalWidth || rendererObj.height !== expectedPhysicalHeight || Math.abs(rendererObj.resolution - expectedResolution) > 0.001;
      
      rendererObj.resolution = expectedResolution;
      rendererObj.resize(logicalWidth, logicalHeight);
      
      params.canvas.style.width = '100%';
      params.canvas.style.height = '100%';
      
      stage.pivot.set(0, 0);
      stage.x = logicalWidth / 2;
      stage.y = logicalHeight / 2;
      
      if (fpsText) {
        fpsText.x = -logicalWidth / 2 + 20;
        fpsText.y = -logicalHeight / 2 + 20;
      }
      if (inputLagText) {
        inputLagText.x = -logicalWidth / 2 + 20;
        inputLagText.y = -logicalHeight / 2 + 40;
      }
      if (netPingText) {
        netPingText.x = -logicalWidth / 2 + 20;
        netPingText.y = -logicalHeight / 2 + 60;
      }
      if (netGraphGfx) {
        netGraphGfx.x = -logicalWidth / 2 + 20;
        netGraphGfx.y = -logicalHeight / 2 + 80;
      }
      if (netLossText) {
        netLossText.x = -logicalWidth / 2 + 20;
        netLossText.y = -logicalHeight / 2 + 124;
      }

      // If it is the first frame of the change, mark to re-orient the next frame as well (double-sync)
      if (changed && !needsRecenter) {
        needsRecenter = true;
      } else {
        needsRecenter = false;
      }
    }
    canvasDims.width = logicalWidth;
    canvasDims.height = logicalHeight;
    return canvasDims;
  }

  function updateHalo(roomState){
    var pos = roomState.getPlayer(thisRenderer.followPlayerId)?.disc?.pos;
    if (thisRenderer.currentPlayerDistinction && pos){
      customHaloInfo.gr.x = pos.x;
      customHaloInfo.gr.y = pos.y;
      customHaloInfo.gr.visible = true;
      return;
    }
    customHaloInfo.gr.visible = false;
  };

  var NET_GRAPH_SAMPLES = 30;
  var NET_GRAPH_WIDTH = 120;
  var NET_GRAPH_HEIGHT = 40;
  var NET_GRAPH_MAX_MS = 250;

  function pingColor(ms){
    return ms < 60 ? "#33ff33" : (ms < 120 ? "#ffff33" : "#ff3333");
  }

  function renderNetGraphBars(){
    if (!netGraphGfx) return;
    netGraphGfx.clear();
    netGraphGfx.rect(0, 0, NET_GRAPH_WIDTH, NET_GRAPH_HEIGHT);
    netGraphGfx.fill({ color: 0x000000, alpha: 0.35 });

    var barWidth = NET_GRAPH_WIDTH / NET_GRAPH_SAMPLES;
    var startIndex = Math.max(0, netHistory.length - NET_GRAPH_SAMPLES);
    for (var i = startIndex; i < netHistory.length; i++){
      var sample = netHistory[i];
      var slot = i - startIndex;
      var x = slot * barWidth;
      var barHeight, color;
      if (sample < 0){
        barHeight = NET_GRAPH_HEIGHT;
        color = 0xff2222;
      } else {
        var clamped = Math.min(sample, NET_GRAPH_MAX_MS);
        barHeight = Math.max(1, (clamped / NET_GRAPH_MAX_MS) * NET_GRAPH_HEIGHT);
        color = sample < 60 ? 0x33ff33 : (sample < 120 ? 0xffff33 : 0xff3333);
      }
      netGraphGfx.rect(x, NET_GRAPH_HEIGHT - barHeight, Math.max(1, barWidth), barHeight);
      netGraphGfx.fill({ color });
    }
  }

  function refreshNetHud(){
    if (netPingText){
      if (netHistory.length === 0){
        netPingText.text = "Ping: -- ms";
        netPingText.style.fill = "#00FFFF";
      } else {
        netPingText.text = "Ping: " + (((10*netMedianPing)|0)/10) + "ms  (max " + (((10*netMaxPingValue)|0)/10) + ")";
        netPingText.style.fill = pingColor(netMedianPing);
      }
    }
    if (netLossText){
      var lossCount = 0;
      for (var i = 0; i < netHistory.length; i++) if (netHistory[i] < 0) lossCount++;
      var lossPct = netHistory.length ? Math.round(100 * lossCount / netHistory.length) : 0;
      netLossText.text = "Packet Loss: " + lossPct + "%";
      netLossText.style.fill = lossPct === 0 ? "#8ed2ab" : (lossPct < 10 ? "#ffff33" : "#ff5555");
    }
    renderNetGraphBars();
  }

  // The FPS, input lag and network HUD: shown as the settings say, unless a plugin hides it.
  var hudHidden = false;
  function applyHudVisibility(){
    if (fpsText) fpsText.visible = thisRenderer.showFPS && !hudHidden;
    if (inputLagText) inputLagText.visible = thisRenderer.showInputLag && !hudHidden;
    var netGraphVisible = thisRenderer.showNetGraph && !thisRenderer.room?.isHost && !hudHidden;
    if (netPingText) netPingText.visible = netGraphVisible;
    if (netGraphGfx) netGraphGfx.visible = netGraphVisible;
    if (netLossText) netLossText.visible = false;
  }

  // Used by client plugins (app.hideHud): hides the HUD without changing the player's settings.
  this.setHudHidden = function(hidden){
    hidden = !!hidden;
    if (hidden === hudHidden) return;
    hudHidden = hidden;
    applyHudVisibility();
  };

  function handleNetPingChange(raw, median, max){
    netMedianPing = median;
    netMaxPingValue = max;
    netHistory.push(raw);
    if (netHistory.length > NET_GRAPH_SAMPLES) netHistory.shift();
    refreshNetHud();
    params.onPingChange?.(raw, median, max);
  }

  this.initialize = function(){
  var bottomEl = document.getElementsByClassName("chatbox-view")[0];
  this.resizeObserver = new ResizeObserver(function(entries){
    thisRenderer.bottomPaddingPx = entries[0].contentRect.height;
  });
  this.resizeObserver.observe(bottomEl);
  if (thisRenderer.room) thisRenderer.room.onPingChange = handleNetPingChange;
    function loadScript(src, onload){
      var e = document.createElement("script");
      e.onload = onload;
      e.src = src;
      document.body.appendChild(e);
      return e;
    }

    async function isWebGPUSupported(){
      if (!('gpu' in navigator)) return false;
      try {
        const adapter = await navigator.gpu.requestAdapter();
        return !!adapter;
      } catch (e) {
        return false;
      }
    }

    async function createRenderer(){
      const wantsWebGPU = thisRenderer.webGPU && await isWebGPUSupported();

      const rendererOptions = {
        view: params.canvas,
        antialias: true,
        resolution: window.devicePixelRatio * thisRenderer.resolutionScale,
        autoDensity: false,
        backgroundColor: "#1099bb",
        forceFXAA: true,
        legacy: false,
        powerPreference: "high-performance",
      };

      rendererObj = wantsWebGPU ? new PIXI.WebGPURenderer() : new PIXI.WebGLRenderer();

      try {
        await rendererObj.init(rendererOptions);
      } catch (e) {
        console.warn("WebGL fallback", e);
        rendererObj = new PIXI.WebGLRenderer();
        await rendererObj.init(rendererOptions);
      }

      _regenerateNecessaryObjects();
    }
    
    scriptElem = loadScript("pixi/pixi.min.js", ()=>{
      texture1 = PIXI.Texture.from(params.images?.grass);
      texture2 = PIXI.Texture.from(params.images?.concrete);
      texture3 = PIXI.Texture.from(params.images?.concrete2);
      texture4 = PIXI.Texture.from(params.images?.typing);
      thisRenderer.followPlayerId = thisRenderer.room?.currentPlayerId;

      createRenderer();
    });
  };

  this.finalize = function(){
    disposeAllAvatarEntries(); // before the stages: their textures are shared by the discs
    [...paintedEntries.keys()].forEach(disposePaintedEntry);
    if (thisRenderer.room && thisRenderer.room.onPingChange === handleNetPingChange) thisRenderer.room.onPingChange = null;
    netGraphGfx = null;
    netPingText = null;
    netLossText = null;
    netHistory = [];
    netMedianPing = 0;
    netMaxPingValue = 0;
    stage?.destroy(true);
    stage2?.destroy(true);
    stage3?.destroy(true);
    rendererObj?.destroy(true);
    scriptElem && document.body.removeChild(scriptElem);
    scriptElem = null;
    if (PIXI) PIXI=null;
    rendererObj = null;
    stage = null;
    stage2 = null;
    stage3 = null;
    texture1?.destroy(true);
    texture2?.destroy(true);
    texture3?.destroy(true);
    texture4?.destroy(true);
    texture1 = null;
    texture2 = null;
    texture3 = null;
    texture4 = null;
    customDiscInfo = null;
    customJointInfo = null;
    customSegmentInfo = null;
    customHaloInfo = null;
    textInfo = null;
    locationIndicatorInfo = null;
    chatIndicatorInfo = null;
    _stopCustomLoop();
    _untrackParentSize();
    thisRenderer.resizeObserver?.disconnect();
    thisRenderer.resizeObserver = null;
  };

  var customLoopId = null;
  var renderFromCustomLoop = false;
  const RenderResult = {
    skipped: 0,
    rendered: 1,
    blocked: 2,     // WebGPU: waiting for onSubmittedWorkDone, the promise restarts the loop
  };
  // How long to wait before re-checking when there is nothing to draw (lobby, game stopped...).
  // Spinning the loop there just burned a full CPU core for nothing.
  const IDLE_RETRY_MS = 8;

  function _resetFrameThrottleState() {
    framesInFlight = 0;
    renderBlockedByGPU = false;
    forceImmediateRender = false;
    messagePending = false;
    rendererLifecycleToken++;
  }

  function _resolveFrameCompletion(token) {
    if (token !== rendererLifecycleToken)
      return;
    framesInFlight = Math.max(0, framesInFlight - 1);
    if (renderBlockedByGPU && isLoopRunning) {
      renderBlockedByGPU = false;
      // Go through _postToLoop so the messagePending guard is respected; posting directly
      // could start a second, parallel loop chain (double CPU usage, broken frame pacing).
      _postToLoop();
    }
  }

  function _trackSubmittedFrame(queue) {
    framesInFlight++;
    const token = rendererLifecycleToken;
    queue.onSubmittedWorkDone().then(
      ()=>_resolveFrameCompletion(token),
      ()=>_resolveFrameCompletion(token)
    );
  }

  function _getGPUQueue() {
    return rendererObj?.gpu?.device?.queue;
  }

  function _doRender() {
    if (!stage || !stage2 || !stage3)
      return RenderResult.skipped;
    if (!params.paintGame || !rendererObj)
      return RenderResult.skipped;
    const queue = _getGPUQueue();
    if (queue?.onSubmittedWorkDone && framesInFlight >= maxFramesInFlight) {
      renderBlockedByGPU = true;
      return RenderResult.blocked;
    }
    var extrapolatedRoomState = thisRenderer.room.extrapolate(thisRenderer.extrapolation, true);
    if (!extrapolatedRoomState.gameState)
      return RenderResult.skipped;

    // 1. Synchronize dimensions and capture final LOGICAL values immediately
    const currentDims = resizeCanvas();
    const currentWidth = currentDims.width;
    const currentHeight = currentDims.height;

    var time = window.performance.now();
    spf = (time-lastRenderTime)/1000;
    var followPlayer = extrapolatedRoomState.getPlayer(thisRenderer.followPlayerId), followDisc = followPlayer?.disc;
    
    // USE the newly confirmed dimensions for the camera and framing
    var stadium = extrapolatedRoomState.gameState.stadium;
    var maxViewWidth = 2*stadium.width+100;
    var zoomCoeff = thisRenderer.zoomCoeff;
    if (currentWidth/zoomCoeff > maxViewWidth){
      zoomCoeff = currentWidth/maxViewWidth;
    }
    var viewWidth = currentWidth/zoomCoeff;
    var viewHeight = currentHeight/zoomCoeff;
    var geo = computeViewportGeometry(stadium, viewWidth, viewHeight, zoomCoeff);
    
    lastRenderTime = time;
    updateCameraOrigin(extrapolatedRoomState.gameState, followDisc, geo, spf);
    update(extrapolatedRoomState, geo);
    if (extrapolatedRoomState.gameState.pauseGameTickCounter<=0){
      updateText(spf);
      renderText();
    }
    if (thisRenderer.showFPS && fpsText) {
      fpsFrameCount++;
      if (time - fpsLastSecond >= 1000) {
        fpsDisplay = fpsFrameCount;
        fpsFrameCount = 0;
        fpsLastSecond = time;
        fpsText.text = "FPS: " + fpsDisplay;
      }
    }
    if (thisRenderer.showInputLag && inputLagText && thisRenderer.room._lastInputTime) {
      const currentInputTime = thisRenderer.room._lastInputTime;
      if (currentInputTime !== lastProcessedInputTime) {
        const lag = time - currentInputTime;
        inputLagRollingSum += lag;
        inputLagRollingCount++;
        lastProcessedInputTime = currentInputTime;
      }
      
      if (inputLagRollingCount >= 10) {
        const avgLag = inputLagRollingSum / inputLagRollingCount;
        inputLagText.text = "Input Lag: " + avgLag.toFixed(2) + "ms";
        inputLagRollingSum = 0;
        inputLagRollingCount = 0;
      }
    }
    rendererObj.render({container: stage});
    if (queue?.onSubmittedWorkDone) {
      renderBlockedByGPU = false;
      _trackSubmittedFrame(queue);
    }
    params.onRequestAnimationFrame?.(extrapolatedRoomState);
    return RenderResult.rendered;
  }

  var messageChannel = null;
  var isLoopRunning = false;
  var targetFrameTime = 0;
  var messagePending = false;

  function _postToLoop() {
    if (messagePending || !messageChannel) return;
    messagePending = true;
    messageChannel.port2.postMessage(null);
  }

  function _onLoopMessage() {
    messagePending = false;
    if (!isLoopRunning) return;
    if (customLoopId != null) {
      clearTimeout(customLoopId);
      customLoopId = null;
    }

    var now = performance.now();
    const bypassFrameLimit = forceImmediateRender;

    // If targetFPS > 0, we prioritize that. 
    if (thisRenderer.targetFPS > 0 && !bypassFrameLimit) {
      if (now < targetFrameTime) {
        // Not time yet? Use a hybrid approach to save CPU
        var remaining = targetFrameTime - now;
        if (remaining > 5) {
          // If more than 5ms remaining, use a passive sleep to save CPU
          customLoopId = setTimeout(() => {
            if (isLoopRunning) _postToLoop();
          }, remaining - 2); // Wait until almost the right time
        } else {
          // SPIN MODE: Check in every possible tick for sub-ms precision
          _postToLoop();
        }
        return;
      }
      // TIME TO RENDER
      targetFrameTime = Math.max(now, targetFrameTime + 1000 / thisRenderer.targetFPS);
    }

    renderFromCustomLoop = true;
    thisRenderer.room._flushPendingKeyState?.();
    const renderResult = _doRender();
    renderFromCustomLoop = false;
    if (renderResult === RenderResult.rendered) {
      forceImmediateRender = false;
      if (thisRenderer.targetFPS > 0 && bypassFrameLimit)
        targetFrameTime = now + 1000 / thisRenderer.targetFPS;
    }
    if (renderResult === RenderResult.blocked)
      return;
    if (renderResult === RenderResult.skipped) {
      customLoopId = setTimeout(() => {
        customLoopId = null;
        if (isLoopRunning) _postToLoop();
      }, IDLE_RETRY_MS);
      return;
    }

    // Continue the loop
    _postToLoop();
  }

  function _scheduleNextTick() {
    if (!isLoopRunning) return;
    targetFrameTime = performance.now();
    _postToLoop();
  }

  function _customRenderTick() {
    _scheduleNextTick();
  }

  function _requestImmediateRender() {
    if (!isLoopRunning)
      return;
    forceImmediateRender = true;
    if (customLoopId != null) {
      clearTimeout(customLoopId);
      customLoopId = null;
    }
    _postToLoop();
  }

  function _startCustomLoop() {
    if (isLoopRunning) return;
    _resetFrameThrottleState();
    // A fresh channel each start: _stopCustomLoop closes the ports, so reusing the old one
    // would make a re-initialized renderer silently never draw.
    messageChannel = new MessageChannel();
    messageChannel.port1.onmessage = _onLoopMessage;
    isLoopRunning = true;
    _scheduleNextTick();
  }

  function _stopCustomLoop() {
    isLoopRunning = false;
    _resetFrameThrottleState();
    if (customLoopId != null) {
      clearTimeout(customLoopId);
      customLoopId = null;
    }
    if (messageChannel) {
      messageChannel.port1.onmessage = null;
      messageChannel.port1.close();
      messageChannel.port2.close();
      messageChannel = null;
    }
  }

  this.render = function(){ // render logic here. called inside requestAnimationFrame callback
    // When custom loop is active, skip rAF-triggered renders to avoid double-rendering
    if (isLoopRunning && !renderFromCustomLoop)
      return;
    _doRender();
  };

  this.requestImmediateRender = function() {
    _requestImmediateRender();
  };

  // Start the custom render loop once the renderer is ready
  var _origInitialize = this.initialize;
  this.initialize = function() {
    _origInitialize?.call(thisRenderer);
    _startCustomLoop();
  };

  this.fps = function(){
    return 1/spf;
  };

  // Which graphics backend actually ended up running (used by the benchmark report).
  this.getBackendName = function(){
    if (!rendererObj) return null;
    if (rendererObj.gpu) return "webgpu";
    if (rendererObj.gl) return "webgl" + (rendererObj.context?.webGLVersion ?? "");
    return "unknown";
  };

  // you can keep track of changes using these callbacks, and apply them in your render logic:

  this.onPlayerChatIndicatorChange = function(id, value, customData){ // wl (a, b)
    chatIndicatorInfo[id] && (chatIndicatorInfo[id].active = value);
  };

  this.onPlayerJoin = function(playerObj, customData){
    if (!stage2) return;
    if (playerObj.disc) {
      _addMissingDiscInfos();
      _addLocationIndicatorForPlayer(playerObj.id, playerObj.team.color);
    }
    _addChatIndicatorForPlayer(playerObj.id);
  };

  this.onPlayerLeave = function (playerObj, reason, isBanned, byId, customData) {
    _removeDiscByPlayerId(playerObj.id);
    _removeChatIndicatorForPlayer(playerObj.id);
    _removeLocationIndicatorForPlayer(playerObj.id);
  };

  this.onPlayerTeamChange = function (id, teamId, byId, customData) {
    if (!customDiscInfo) return;
    const player = thisRenderer.room.getPlayer(id);
    const hadDiscInfo = customDiscInfo.some(info => info && info.playerId === id);
    const hasDiscNow = !!player?.disc;

    if (hadDiscInfo && !hasDiscNow) {
      _removeDiscByPlayerId(id);
      _removeLocationIndicatorForPlayer(id);
      _removeChatIndicatorForPlayer(id);
    } else if (!hadDiscInfo && hasDiscNow) {
      _addMissingDiscInfos();
      _addLocationIndicatorForPlayer(id, player.team.color);
      _addChatIndicatorForPlayer(id);
    } else if (hadDiscInfo && hasDiscNow) {
      // Red <-> blue: the game destroys the player's disc and appends a new one at the end of
      // the discs array, so the other players' discs shift down one index. Mirror that here.
      _removeDiscByPlayerId(id);
      _addMissingDiscInfos();
      // The off-screen arrow keeps the color it was created with: rebuild it with the new team color.
      _removeLocationIndicatorForPlayer(id);
      _addLocationIndicatorForPlayer(id, player.team.color);
    }
  };

  this.onVariableValueChange = function(addonObject, variableName, oldValue, newValue){
    if (addonObject!=thisRenderer)
      return;
    switch(variableName){
      case "squarePlayers":
        redrawHalo();
        // Let update() redraw each player disc next frame, matched to the right player.
        customDiscInfo?.forEach(info => { if (info) info.teamCache = null; });
        break;
      case "drawBackground":
      case "showInvisibleSegments":
      case "showVertices":
      case "generalLineWidth":
      case "discLineWidth":
        _regenerateNecessaryObjects();
        break;
      case "showFPS":
      case "showInputLag":
      case "showNetGraph":
        applyHudVisibility();
        break;
      case "resolutionScale":
        if (rendererObj) {
            rendererObj.resolution = window.devicePixelRatio * newValue;
            _regenerateNecessaryObjects();
        }
        break;
      case "displayMode":
      case "resolution":
        resizeCanvas();
        break;
    }
  };

  this.onTeamGoal = function(teamId, goalId, goal, ballDiscId, ballDisc, customData){ // Ni (a)
    addText((teamId==Team.red.id) ? textInfo.redScore : textInfo.blueScore);
  };

  this.onGameStart = function(byId, customData){ // Ki (a)
    _regenerateNecessaryObjects();
    resetTexts();
  };

  this.onGameEnd = function(winningTeamId, customData){ // Oi (a)
    addText((winningTeamId==Team.red.id) ? textInfo.redVictory : textInfo.blueVictory);
  };

  this.onGameStop = function(winningTeamId, customData){
    stage?.destroy();
    stage = null;
    customDiscInfo = null;
    customJointInfo = null;
  };

  this.onTimeIsUp = function(customData){ // Pi ()
    addText(textInfo.timeUp);
  };

  // Map coordinates -> pixels inside the canvas element (CSS px), as drawn in the last frame.
  // Used by plugin overlays (clientPlugins.js) to draw over the field.
  this.mapToCanvas = function(x, y){
    if (!stage2 || !rendererObj) return null;
    var p = stage2.toGlobal({x: x, y: y});
    var el = params.canvas;
    return { x: p.x * el.clientWidth / rendererObj.screen.width, y: p.y * el.clientHeight / rendererObj.screen.height };
  };

  this.zoomIn = function(pixelCoordX, pixelCoordY, zoomCoeff){
    var k = (1-1/zoomCoeff)/scale;
    origin.x += k*(pixelCoordX - (rendererObj ? rendererObj.screen.width/2 : params.canvas.width/2));
    origin.y += k*(pixelCoordY - (rendererObj ? rendererObj.screen.height/2 : params.canvas.height/2));
    scale *= zoomCoeff;
    thisRenderer.zoomCoeff = scale;
    stage2.scale.set(scale, scale);
    return scale;
  };

  this.zoomOut = function(pixelCoordX, pixelCoordY, zoomCoeff){
    var k = (1-zoomCoeff)/scale;
    origin.x += k*(pixelCoordX - (rendererObj ? rendererObj.screen.width/2 : params.canvas.width/2));
    origin.y += k*(pixelCoordY - (rendererObj ? rendererObj.screen.height/2 : params.canvas.height/2));
    scale /= zoomCoeff;
    thisRenderer.zoomCoeff = scale;
    stage2.scale.set(scale, scale);
    return scale;
  };

  this.onWheel = function(event){
    if (event.deltaY<0)
      return thisRenderer.zoomIn(event.offsetX, event.offsetY, thisRenderer.wheelZoomCoeff);
    else
      return thisRenderer.zoomOut(event.offsetX, event.offsetY, thisRenderer.wheelZoomCoeff);
  };

  this.setZoom = function(pixelCoordX, pixelCoordY, targetZoom) {
      var k = (1 - scale / targetZoom) / scale;

      origin.x += k * (pixelCoordX - (rendererObj ? rendererObj.screen.width / 2 : params.canvas.width / 2));
      origin.y += k * (pixelCoordY - (rendererObj ? rendererObj.screen.height / 2 : params.canvas.height / 2));

      scale = targetZoom;
      thisRenderer.zoomCoeff = scale;
      if (stage2 && stage2.scale) {
        stage2.scale.set(targetZoom, targetZoom);
      }

      return scale;
  };

  this.onLanguageChange = function(abbr, customData){
    //_regenerateNecessaryObjects();
  };

  this.onKeyDown = function(e){
    switch(e.keyCode){
      case 107:{ // Numpad '+' key
        thisRenderer.zoomCoeff += 0.1;
        scale += 0.1;
        _regenerateNecessaryObjects();
        break;
      }
      case 109:{ // Numpad '-' key
        thisRenderer.zoomCoeff -= 0.1;
        if (thisRenderer.zoomCoeff<=0){
          thisRenderer.zoomCoeff = 0.01;
          scale = 0.01;
        }
        else
          scale -= 0.1;
        _regenerateNecessaryObjects();
        break;
      }
    }
  };

  this.transformPixelCoordToMapCoord = (x, y)=>({
    x: (x-params.canvas.width/2)/scale+origin.x, 
    y: (y-params.canvas.height/2)/scale+origin.y
  });
  this.transformMapCoordToPixelCoord = (x, y)=>({
    x: scale*(x-origin.x)+params.canvas.width/2, 
    y: scale*(y-origin.y)+params.canvas.height/2
  });
  this.transformPixelDistanceToMapDistance = (dist)=>dist/scale;
  this.transformMapDistanceToPixelDistance = (dist)=>dist*scale;
  this.getOrigin = ()=>origin;
  this.getActualZoomCoefficient = ()=>scale;
  this.setOrigin = (_origin)=>{
    origin.x = _origin.x;
    origin.y = _origin.y;
  };

  // snapshot support

  this.takeSnapshot = function(){
    var { webGPU, extrapolation, zoomCoeff, wheelZoomCoeff, showTeamColors, showAvatars, showPlayerIds, resolutionScale, followPlayerId, restrictCameraOrigin, followMode, showChatIndicators, showFPS, showNetGraph, drawBackground, squarePlayers, currentPlayerDistinction, showInvisibleSegments, showVertices, generalLineWidth, discLineWidth, displayMode, resolution } = thisRenderer;
    return {
      webGPU, 
      extrapolation, 
      showTeamColors, 
      showAvatars, 
      showPlayerIds, 
      zoomCoeff, 
      wheelZoomCoeff, 
      resolutionScale, 
      showChatIndicators, 
      showFPS, 
      showNetGraph,
      restrictCameraOrigin, 
      followMode, 
      followPlayerId, 
      drawBackground, 
      squarePlayers, 
      currentPlayerDistinction, 
      showInvisibleSegments, 
      showVertices, 
      generalLineWidth, 
      discLineWidth,
      displayMode,
      resolution,
      /*
      customDiscInfo: JSON.parse(JSON.stringify(customDiscInfo)), 
      customJointInfo: JSON.parse(JSON.stringify(customJointInfo)), 
      customSegmentInfo: JSON.parse(JSON.stringify(customSegmentInfo)), 
      customHaloInfo: JSON.parse(JSON.stringify(customHaloInfo)), 
      textInfo: JSON.parse(JSON.stringify(textInfo)), 
      locationIndicatorInfo: JSON.parse(JSON.stringify(locationIndicatorInfo)), 
      chatIndicatorInfo: JSON.parse(JSON.stringify(chatIndicatorInfo)), 
      */
      scale,
      origin: JSON.parse(JSON.stringify(origin)), 
      gamePaused
    };
  };

  this.useSnapshot = function(snapshot){
    var { webGPU, extrapolation, zoomCoeff, wheelZoomCoeff, showTeamColors, showAvatars, showPlayerIds, resolutionScale, followPlayerId, restrictCameraOrigin, followMode, showChatIndicators, showFPS, showNetGraph, drawBackground, squarePlayers, currentPlayerDistinction, showInvisibleSegments, showVertices, generalLineWidth, discLineWidth, displayMode, resolution } = snapshot;
    Object.assign(thisRenderer, {
      webGPU, 
      extrapolation, 
      showTeamColors, 
      showAvatars, 
      showPlayerIds, 
      zoomCoeff, 
      wheelZoomCoeff, 
      resolutionScale, 
      showChatIndicators, 
      showFPS, 
      showNetGraph,
      restrictCameraOrigin, 
      followMode, 
      followPlayerId, 
      drawBackground, 
      squarePlayers, 
      currentPlayerDistinction, 
      showInvisibleSegments, 
      showVertices, 
      generalLineWidth, 
      discLineWidth,
      displayMode,
      resolution
    });
    /*
    customDiscInfo = snapshot.customDiscInfo;
    customJointInfo = snapshot.customJointInfo;
    customSegmentInfo = snapshot.customSegmentInfo;
    customHaloInfo = snapshot.customHaloInfo;
    textInfo = snapshot.textInfo;
    locationIndicatorInfo = snapshot.locationIndicatorInfo;
    chatIndicatorInfo = snapshot.chatIndicatorInfo;
    */
    scale = snapshot.scale;
    origin = snapshot.origin;
    gamePaused = snapshot.gamePaused;
  };
};
