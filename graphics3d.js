// Exact Classic Monopoly 3D Board Renderer
// Matches the authentic Hasbro/Classic Monopoly board layout, corners, center artwork,
// colored property bands, crisp black grid borders, single-direction readable text,
// 3D green houses & red hotels, 3D dice, and full touchscreen pinch-to-zoom & pan.
class BoardRenderer3D {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0f19);
    if (this.container) {
      this.container.style.background = '#0b0f19';
    }
    this.camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 260);
    this.onGraphicsReloaded = null;
    this.initWebGLRenderer();

    this.camSpherical = { radius: 31, theta: Math.PI * 0.5, phi: 0.52 };
    this.camTarget = new THREE.Vector3(0, 0, 0);
    this.goalSpherical = null;
    this.goalTarget = null;

    this.isDragging = false;
    this.isPanning = false;
    this.prevMouse = { x: 0, y: 0 };
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.35);
    this.touchOneFingerMode = 'pan';
    this.panVelocity = new THREE.Vector2(0, 0);
    this.rotVelocity = { theta: 0, phi: 0 };

    this.tileMeshes = [];
    this.tileCoords = [];
    this.ownerStrips = [];
    this.buildingGroups = [];
    this.dangerGroup = new THREE.Group();
    this.scene.add(this.dangerGroup);
    this._sharedDangerGeos = null;
    this._sharedDangerMats = null;
    this._dangerBadgeSprites = [];
    this._lastDangerKey = '';
    this.tokenMeshes = new Map();
    this.diceMeshes = [];
    this._turnIndicatorMesh = null;
    this._turnIndicatorCacheKey = null;
    this.diceAnim = null;
    this.followPawnId = null;
    this._savedFollowCam = null;
    this.isDragging = false;
    this.isPanning = false;
    this.panVelocity.set(0, 0);
    this.rotVelocity.theta = 0;
    this.rotVelocity.phi = 0;
    this.cardAnim = null;
    this._sharedHouseMats = null;
    this._sharedHotelMats = null;
    this._sharedIndicatorMats = null;
    this._sharedBuildingGeos = null;
    this._sharedTokenGeos = null;
    this._sharedTokenMats = null;
    this._sharedTileGeos = null;
    this._sharedTileSideMat = null;
    this._deckSliceGeo = null;
    this._deckSideMat = null;
    this._deckTopMats = [];
    this._diceGeo = null;
    this._diceMats = [];
    this._outerBoardMesh = null;
    this._hoverDirty = false;
    this._hoverRafId = null;
    this._lastHoverTile = undefined;
    this._rafId = null;
    this._needsRender = true;
    this._isPageHidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
    this._lastAnimTs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.raycaster = new THREE.Raycaster();
    this.mouseNDC = new THREE.Vector2(-99, -99);
    this.onTileHover = null;

    this.initLights();
    this.buildBoard();
    this.buildCenterCardDecks();
    this.buildDice();
    this.bindControls();
    this.bindVisibilityHandler();
    this.resetCamera(false, false);
    this.requestRender();
  }

  bindVisibilityHandler() {
    if (this._visibilityBound || typeof document === 'undefined') return;
    this._visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      this._isPageHidden = Boolean(document.hidden);
      if (this._isPageHidden) {
        if (this._rafId !== null) {
          cancelAnimationFrame(this._rafId);
          this._rafId = null;
        }
        if (this._hoverRafId !== null) {
          cancelAnimationFrame(this._hoverRafId);
          this._hoverRafId = null;
        }
      } else {
        this._lastAnimTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.requestRender();
      }
    });
  }

  requestRender() {
    this._needsRender = true;
    if (this._inAnimate || this._isPageHidden || this._rafId !== null) return;
    this._lastAnimTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._rafId = requestAnimationFrame(() => this.animate());
  }

  scheduleHoverCheck() {
    this._hoverDirty = true;
    if (this._isPageHidden || this._hoverRafId !== null) return;
    this._hoverRafId = requestAnimationFrame(() => {
      this._hoverRafId = null;
      if (!this._hoverDirty || !this.onTileHover || this.isDragging || this.isPanning) return;
      this._hoverDirty = false;
      this.raycaster.setFromCamera(this.mouseNDC, this.camera);
      const hits = this.raycaster.intersectObjects(this.tileMeshes);
      const hitTile = hits.length > 0 ? hits[0].object.userData.tileIndex : null;
      if (hitTile !== this._lastHoverTile) {
        this._lastHoverTile = hitTile;
        this.onTileHover(hitTile);
      }
    });
  }

  isPhoneDevice() {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isMobileUA = /Android|iPhone|iPod|Windows Phone|Mobile/i.test(ua);
    const isSmallScreen = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 640;
    return isMobileUA || isSmallScreen;
  }

  detectSoftwareWebGL() {
    try {
      const gl = this.renderer?.getContext?.();
      if (!gl) return false;
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = debugInfo
        ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
      return /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(String(rendererStr || ''));
    } catch (_) {
      return false;
    }
  }

  getTargetPixelRatio() {
    if (this._isSoftwareGl) return 1;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(dpr, this.isPhoneDevice() ? 2 : 3);
  }

  getBoardTexScale(kind = 'tile') {
    if (this._isSoftwareGl) return 1;
    const maxTex = this.renderer?.capabilities?.maxTextureSize || 2048;
    const isWebGL2 = Boolean(this.renderer?.capabilities?.isWebGL2);
    const isPhone = this.isPhoneDevice();
    if (kind === 'center') {
      if (isWebGL2 && maxTex >= 4096 && !isPhone) return 3;
      return maxTex >= 2048 ? 2 : 1;
    }
    return isPhone ? 1.5 : 2;
  }

  configureHighResTexture(tex) {
    if (!tex) return tex;
    const maxAniso = this.renderer?.capabilities?.getMaxAnisotropy?.() || 1;
    tex.anisotropy = maxAniso;
    const isWebGL2 = Boolean(this.renderer?.capabilities?.isWebGL2);
    const img = tex.image;
    const isPOT = img && (img.width & (img.width - 1)) === 0 && (img.height & (img.height - 1)) === 0;
    if (isWebGL2 || isPOT) {
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
    } else {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
    }
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  disposeCardAnimMesh(mesh) {
    if (!mesh) return;
    this.scene.remove(mesh);
    try { mesh.geometry?.dispose(); } catch (_) {}
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const disposed = new Set();
    mats.forEach((m) => {
      if (!m || disposed.has(m)) return;
      disposed.add(m);
      try { m.map?.dispose(); } catch (_) {}
      try { m.dispose(); } catch (_) {}
    });
  }

  initWebGLRenderer() {
    if (this._contextLostWatchdog) {
      clearTimeout(this._contextLostWatchdog);
      this._contextLostWatchdog = null;
    }
    if (this.renderer) {
      try {
        if (!this.renderer.getContext?.()?.isContextLost?.()) {
          this.renderer.forceContextLoss?.();
        }
      } catch (_) {}
      if (this.renderer.domElement && this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      try {
        this.renderer.dispose();
      } catch (_) {}
      this.renderer = null;
    }

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this._isSoftwareGl = this.detectSoftwareWebGL();
    this.renderer.setClearColor(0x0b0f19, 1);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this._contextLostWatchdog) clearTimeout(this._contextLostWatchdog);
      this._contextLostWatchdog = setTimeout(() => {
        this._contextLostWatchdog = null;
        if (this.renderer?.getContext?.()?.isContextLost?.()) {
          this.reloadGraphics(true);
        }
      }, 2500);
    }, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      if (this._contextLostWatchdog) {
        clearTimeout(this._contextLostWatchdog);
        this._contextLostWatchdog = null;
      }
      this.reloadGraphics(false);
    }, false);
  }

  initLights() {
    const ambient = new THREE.AmbientLight(0xffffff, 0.88);
    this.scene.add(ambient);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.65);
    dirLight.position.set(10, 28, 12);
    dirLight.castShadow = true;
    const shadowSize = this._isSoftwareGl ? 1024 : 2048;
    dirLight.shadow.mapSize.width = shadowSize;
    dirLight.shadow.mapSize.height = shadowSize;
    dirLight.shadow.bias = -0.0004;
    const d = 16;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    this.scene.add(dirLight);
  }

  // Balanced Classic Board Geometry:
  // Corner squares are C x C (2.28 x 2.28), Edge properties are W x C (1.54 x 2.28)
  // Gives left & right column properties generous vertical height while keeping authentic Monopoly proportions
  getTileLayout(index) {
    const C = 2.28;
    const W = 1.54;
    const innerSpan = 9 * W; // 13.86
    const halfInner = innerSpan * 0.5; // 6.93
    const cornerCenter = halfInner + C * 0.5; // 8.07

    // 0: Bottom-Right Corner (GO)
    if (index === 0) return { x: cornerCenter, z: cornerCenter, w: C, d: C, side: 0, isCorner: true };
    // 1..9: Bottom Row (Right to Left)
    if (index >= 1 && index <= 9) {
      const k = index - 1;
      return { x: halfInner - (k + 0.5) * W, z: cornerCenter, w: W, d: C, side: 0, isCorner: false };
    }
    // 10: Bottom-Left Corner (IN JAIL / JUST VISITING)
    if (index === 10) return { x: -cornerCenter, z: cornerCenter, w: C, d: C, side: 1, isCorner: true };
    // 11..19: Left Row (Bottom to Top)
    if (index >= 11 && index <= 19) {
      const k = index - 11;
      return { x: -cornerCenter, z: halfInner - (k + 0.5) * W, w: C, d: W, side: 1, isCorner: false };
    }
    // 20: Top-Left Corner (FREE PARKING)
    if (index === 20) return { x: -cornerCenter, z: -cornerCenter, w: C, d: C, side: 2, isCorner: true };
    // 21..29: Top Row (Left to Right)
    if (index >= 21 && index <= 29) {
      const k = index - 21;
      return { x: -halfInner + (k + 0.5) * W, z: -cornerCenter, w: W, d: C, side: 2, isCorner: false };
    }
    // 30: Top-Right Corner (GO TO JAIL)
    if (index === 30) return { x: cornerCenter, z: -cornerCenter, w: C, d: C, side: 3, isCorner: true };
    // 31..39: Right Row (Top to Bottom)
    const k = index - 31;
    return { x: cornerCenter, z: -halfInner + (k + 0.5) * W, w: C, d: W, side: 3, isCorner: false };
  }

  // Classic Pastel Mint-Cream Center Board with Diagonal Red MONOPOLY Banner,
  // Mascot Figure, Blue Community Chest Card Box, and Orange Chance Card Box
  createCenterBoardTexture() {
    const scale = this.getBoardTexScale('center');
    const c = document.createElement('canvas');
    c.width = Math.round(1024 * scale);
    c.height = Math.round(1024 * scale);
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    // Classic Monopoly mint-cream surface (#cde6d0)
    ctx.fillStyle = '#cde6d0';
    ctx.fillRect(0, 0, 1024, 1024);

    // Subtle fold crease lines across center
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(512, 0);
    ctx.lineTo(512, 1024);
    ctx.moveTo(0, 512);
    ctx.lineTo(1024, 512);
    ctx.stroke();

    // Outer crisp black frame of the center pit
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 1016, 1016);

    // 1. Top-Left Diagonal Blue COMMUNITY CHEST Card Deck Slot
    ctx.save();
    ctx.translate(230, 235);
    ctx.rotate(-Math.PI / 4);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 5;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(-125, -82, 250, 164);
    ctx.setLineDash([]);
    ctx.fillStyle = '#60a5fa';
    ctx.fillRect(-112, -70, 224, 140);
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 4;
    ctx.strokeRect(-112, -70, 224, 140);
    // Treasure chest illustration
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(-40, -18, 80, 46);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-10, -4, 20, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 18px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('COMMUNITY CHEST', 0, 52);
    ctx.restore();

    // 2. Bottom-Right Diagonal Orange CHANCE Card Deck Slot
    ctx.save();
    ctx.translate(785, 780);
    ctx.rotate(-Math.PI / 4);
    ctx.strokeStyle = '#c2410c';
    ctx.lineWidth = 5;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(-125, -82, 250, 164);
    ctx.setLineDash([]);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(-112, -70, 224, 140);
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 4;
    ctx.strokeRect(-112, -70, 224, 140);
    // Bold '?' symbol
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 88px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 4);
    ctx.restore();

    // 3. Center Diagonal Classic Red MONOPOLY Banner + Mascot
    ctx.save();
    ctx.translate(512, 512);
    ctx.rotate(-Math.PI / 4);

    // Mascot peeking above the banner
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(-62, -108, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Top Hat
    ctx.fillStyle = '#111827';
    ctx.fillRect(-102, -142, 80, 12);
    ctx.fillRect(-88, -182, 52, 42);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-88, -148, 52, 6);

    // White mustache
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(-62, -96, 22, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tagline above red banner
    ctx.fillStyle = '#111827';
    ctx.font = 'italic 700 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('The Fast-Dealing Property Trading Game', 35, -78);

    // Iconic Red Banner Box with White Outer Trim & Drop Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(-314, -56, 640, 128);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-322, -64, 644, 128);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-312, -54, 624, 108);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 4;
    ctx.strokeRect(-312, -54, 624, 108);

    // Bold White MONOPOLY Wordmark
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#111827';
    ctx.shadowOffsetX = 4 * scale;
    ctx.shadowOffsetY = 4 * scale;
    ctx.font = '900 84px Inter, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MONOPOLY', 0, 2);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.restore();

    return this.configureHighResTexture(new THREE.CanvasTexture(c));
  }

  // Draws each of the 4 classic corner tiles accurately
  drawCornerCanvas(ctx, tile, W, H) {
    ctx.fillStyle = '#cde6d0';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, W - 14, H - 14);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (tile.id === 0) {
      // Bottom-Right Corner: GO + Red Arrow
      ctx.fillStyle = '#111827';
      ctx.font = '800 28px Inter, sans-serif';
      ctx.fillText('COLLECT', W * 0.5, 68);
      ctx.fillText('$200 SALARY', W * 0.5, 102);
      ctx.fillText('AS YOU PASS', W * 0.5, 136);

      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 6;
      ctx.font = '900 156px Inter, Arial Black, sans-serif';
      ctx.fillText('GO', W * 0.5, 275);
      ctx.strokeText('GO', W * 0.5, 275);

      // Classic Red Left-Pointing Arrow at bottom
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(75, 425);
      ctx.lineTo(165, 385);
      ctx.lineTo(165, 408);
      ctx.lineTo(430, 408);
      ctx.lineTo(430, 442);
      ctx.lineTo(165, 442);
      ctx.lineTo(165, 465);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (tile.id === 10) {
      // Bottom-Left Corner: JUST VISITING outer L-rim + Orange IN JAIL Square
      ctx.fillStyle = '#111827';
      ctx.font = '900 44px Inter, sans-serif';
      ctx.fillText('JUST', 72, 210);
      ctx.fillText('VISITING', 295, 456);

      // Orange Jail Box in top-right quadrant of the corner
      const jx = 136, jy = 16, jw = 360, jh = 360;
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(jx, jy, jw, jh);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 10;
      ctx.strokeRect(jx, jy, jw, jh);

      // White tilted prison window with iron bars
      ctx.save();
      ctx.translate(jx + jw * 0.5, jy + jh * 0.5);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-95, -95, 190, 190);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 8;
      ctx.strokeRect(-95, -95, 190, 190);
      for (let b = -60; b <= 60; b += 30) {
        ctx.beginPath();
        ctx.moveTo(b, -95);
        ctx.lineTo(b, 95);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = '#111827';
      ctx.font = '900 36px Inter, sans-serif';
      ctx.fillText('IN', jx + 64, jy + 312);
      ctx.fillText('JAIL', jx + 286, jy + 312);
    } else if (tile.id === 20) {
      // Top-Left Corner: FREE PARKING + Red Classic Car
      ctx.fillStyle = '#111827';
      ctx.font = '900 50px Inter, sans-serif';
      ctx.fillText('FREE', W * 0.5, 86);
      ctx.fillText('PARKING', W * 0.5, 426);

      // Classic Red Coupe Illustration
      ctx.save();
      ctx.translate(W * 0.5, H * 0.51);
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 8;
      // Car body
      ctx.beginPath();
      ctx.roundRect(-125, -18, 250, 74, 18);
      ctx.fill();
      ctx.stroke();
      // Cabin roof
      ctx.beginPath();
      ctx.roundRect(-78, -68, 156, 62, 16);
      ctx.fill();
      ctx.stroke();
      // Windshield
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-60, -54, 52, 34);
      ctx.fillRect(8, -54, 52, 34);
      // Wheels
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.arc(-72, 62, 28, 0, Math.PI * 2);
      ctx.arc(72, 62, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-72, 62, 11, 0, Math.PI * 2);
      ctx.arc(72, 62, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (tile.id === 30) {
      // Top-Right Corner: GO TO JAIL + Police Officer
      ctx.fillStyle = '#111827';
      ctx.font = '900 48px Inter, sans-serif';
      ctx.fillText('GO TO', W * 0.5, 84);
      ctx.fillText('JAIL', W * 0.5, 428);

      // Officer Figure
      ctx.save();
      ctx.translate(W * 0.5, H * 0.5);
      // Blue uniform coat
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.roundRect(-76, -15, 152, 115, 22);
      ctx.fill();
      ctx.stroke();
      // Face
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(0, -48, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Police Cap
      ctx.fillStyle = '#1e3a8a';
      ctx.beginPath();
      ctx.ellipse(0, -82, 54, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(0, -82, 10, 0, Math.PI * 2);
      ctx.fill();
      // Pointing arm
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(-102, -16, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Draws classic street / railroad / utility / chance / chest / tax tiles
  // with top color band, crisp black border, and single-direction upright text
  createTileTexture(
    tile,
    layout,
    ownerColor = null,
    currentRentOrPrice = null,
    isMortgaged = false,
    isMonopoly = false,
    canBuild = false
  ) {
    const isSideCol = !layout.isCorner && (layout.side === 1 || layout.side === 3);
    // Match canvas dimensions 1:1 with the 3D tile geometry (W x H) so left & right column tiles
    // have crisp, un-squished proportions!
    const W = layout.isCorner ? 512 : isSideCol ? 540 : 360;
    const H = layout.isCorner ? 512 : isSideCol ? 365 : 512;
    const scale = this.getBoardTexScale('tile');
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    if (layout.isCorner) {
      this.drawCornerCanvas(ctx, tile, W, H);
      return this.configureHighResTexture(new THREE.CanvasTexture(canvas));
    }

    // Classic Monopoly mint-cream tile background (#cde6d0), dimmed slate when mortgaged
    ctx.fillStyle = isMortgaged ? '#94a3b8' : '#cde6d0';
    ctx.fillRect(0, 0, W, H);

    // Crisp black border
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);

    // Subtle luminous inner frame when part of a complete Monopoly set or ready to build
    if (isMonopoly && !isMortgaged) {
      ctx.strokeStyle = canBuild ? '#10b981' : '#facc15';
      ctx.lineWidth = 6;
      ctx.strokeRect(13, 13, W - 26, H - 26);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const bottomTxt =
      currentRentOrPrice !== null
        ? `$${currentRentOrPrice}`
        : tile.price
        ? `$${tile.price}`
        : tile.sub || '';

    if (isSideCol) {
      // Proportional Landscape Layout for Left (side 1) & Right (side 3) Column Tiles:
      // Inner color band sits on the inner edge (right edge for left col, left edge for right col)
      const bandW = 86;
      const bandX = layout.side === 1 ? W - bandW - 10 : 10;
      const bodyCenterX = layout.side === 1 ? (W - bandW) * 0.5 : bandW + (W - bandW) * 0.5;
      const bodyMaxW = W - bandW - 34;

      if (tile.type === 'property') {
        ctx.fillStyle = tile.color;
        ctx.fillRect(bandX, 10, bandW, H - 20);
        if (isMonopoly && !isMortgaged) {
          ctx.strokeStyle = canBuild ? '#34d399' : '#fde047';
          ctx.lineWidth = 6;
          ctx.strokeRect(bandX + 5, 15, bandW - 10, H - 30);
          ctx.fillStyle = canBuild ? '#dcfce7' : '#fef08a';
          ctx.strokeStyle = '#111827';
          ctx.lineWidth = 4;
          ctx.font = '900 32px Inter, Arial, sans-serif';
          const badgeChar = canBuild ? '★' : '★';
          ctx.strokeText(badgeChar, bandX + bandW * 0.5, 42);
          ctx.fillText(badgeChar, bandX + bandW * 0.5, 42);
        }
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 8;
        const lineX = layout.side === 1 ? bandX : bandX + bandW;
        ctx.beginPath();
        ctx.moveTo(lineX, 5);
        ctx.lineTo(lineX, H - 5);
        ctx.stroke();
      }

      // Property / Tile Name
      ctx.fillStyle = '#111827';
      const words = tile.name.split(' ');
      ctx.font = '800 34px Inter, Arial, sans-serif';
      const topY = tile.type === 'property' ? 86 : 70;
      if (words.length === 1) {
        ctx.fillText(tile.name, bodyCenterX, topY + 14, bodyMaxW);
      } else if (words.length === 2) {
        ctx.fillText(words[0], bodyCenterX, topY - 4, bodyMaxW);
        ctx.fillText(words[1], bodyCenterX, topY + 34, bodyMaxW);
      } else {
        ctx.font = '800 30px Inter, Arial, sans-serif';
        ctx.fillText(words[0], bodyCenterX, topY - 16, bodyMaxW);
        ctx.fillText(words[1], bodyCenterX, topY + 18, bodyMaxW);
        ctx.fillText(words.slice(2).join(' '), bodyCenterX, topY + 52, bodyMaxW);
      }

      // Artwork for Non-Street Tiles on Left/Right Columns
      if (tile.type === 'railroad') {
        ctx.fillStyle = '#111827';
        ctx.fillRect(bodyCenterX - 75, 165, 150, 52);
        ctx.fillRect(bodyCenterX + 15, 130, 56, 38);
        ctx.fillRect(bodyCenterX - 60, 128, 24, 38);
        [bodyCenterX - 52, bodyCenterX - 16, bodyCenterX + 20, bodyCenterX + 52].forEach((wx) => {
          ctx.beginPath();
          ctx.arc(wx, 226, 14, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (tile.type === 'utility') {
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(bodyCenterX, 180, 42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (tile.type === 'chance') {
        ctx.fillStyle = tile.color;
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 7;
        ctx.font = '900 185px Georgia, serif';
        ctx.fillText('?', bodyCenterX, 224);
        ctx.strokeText('?', bodyCenterX, 224);
      } else if (tile.type === 'chest') {
        ctx.fillStyle = '#2563eb';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 6;
        ctx.fillRect(bodyCenterX - 68, 175, 136, 72);
        ctx.strokeRect(bodyCenterX - 68, 175, 136, 72);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.ellipse(bodyCenterX, 173, 58, 18, 0, Math.PI, 0);
        ctx.fill();
        ctx.stroke();
      } else if (tile.type === 'tax') {
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.arc(bodyCenterX, 195, 34, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Ownership Highlight Strip & Black Rent Font
      if (ownerColor) {
        const stripX = layout.side === 1 ? 10 : bandX + bandW;
        const stripW = W - bandW - 20;
        ctx.fillStyle = ownerColor;
        ctx.fillRect(stripX, H - 88, stripW, 78);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(stripX, H - 88);
        ctx.lineTo(stripX + stripW, H - 88);
        ctx.stroke();
      }

      if (bottomTxt && tile.type !== 'chance' && tile.type !== 'chest') {
        ctx.fillStyle = ownerColor ? '#000000' : '#111827';
        ctx.font = '900 38px Inter, Arial, sans-serif';
        ctx.fillText(bottomTxt, bodyCenterX, H - 46, bodyMaxW);
      }
    } else {
      // Portrait Layout for Top (side 2) & Bottom (side 0) Row Tiles
      if (tile.type === 'property') {
        ctx.fillStyle = tile.color;
        ctx.fillRect(10, 10, W - 20, 104);
        if (isMonopoly && !isMortgaged) {
          ctx.strokeStyle = canBuild ? '#34d399' : '#fde047';
          ctx.lineWidth = 6;
          ctx.strokeRect(15, 15, W - 30, 94);
          ctx.fillStyle = canBuild ? '#dcfce7' : '#fef08a';
          ctx.strokeStyle = '#111827';
          ctx.lineWidth = 4;
          ctx.font = '900 32px Inter, Arial, sans-serif';
          ctx.strokeText('★', 42, 42);
          ctx.fillText('★', 42, 42);
        }
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(5, 114);
        ctx.lineTo(W - 5, 114);
        ctx.stroke();
      }

      ctx.fillStyle = '#111827';
      const nameYStart = tile.type === 'property' ? 168 : 76;
      const words = tile.name.split(' ');
      ctx.font = '800 34px Inter, Arial, sans-serif';
      if (words.length === 1) {
        ctx.fillText(tile.name, W * 0.5, nameYStart + 18, W - 32);
      } else if (words.length === 2) {
        ctx.fillText(words[0], W * 0.5, nameYStart, W - 32);
        ctx.fillText(words[1], W * 0.5, nameYStart + 40, W - 32);
      } else {
        ctx.font = '800 30px Inter, Arial, sans-serif';
        ctx.fillText(words[0], W * 0.5, nameYStart - 8, W - 32);
        ctx.fillText(words[1], W * 0.5, nameYStart + 26, W - 32);
        ctx.fillText(words.slice(2).join(' '), W * 0.5, nameYStart + 60, W - 32);
      }

      if (tile.type === 'railroad') {
        ctx.fillStyle = '#111827';
        ctx.fillRect(88, 232, 184, 72);
        ctx.fillRect(198, 184, 74, 52);
        ctx.fillRect(108, 182, 30, 52);
        ctx.beginPath();
        ctx.moveTo(88, 304);
        ctx.lineTo(62, 332);
        ctx.lineTo(106, 332);
        ctx.closePath();
        ctx.fill();
        [115, 165, 215, 255].forEach((wx) => {
          ctx.beginPath();
          ctx.arc(wx, 318, 18, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (tile.type === 'utility' && tile.id === 12) {
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(W * 0.5, 245, 58, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#64748b';
        ctx.fillRect(W * 0.5 - 26, 296, 52, 34);
        ctx.strokeRect(W * 0.5 - 26, 296, 52, 34);
      } else if (tile.type === 'utility' && tile.id === 28) {
        ctx.fillStyle = '#94a3b8';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 7;
        ctx.fillRect(96, 236, 168, 32);
        ctx.strokeRect(96, 236, 168, 32);
        ctx.fillRect(164, 192, 32, 46);
        ctx.fillRect(128, 184, 104, 18);
        ctx.fillRect(232, 268, 32, 34);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(248, 326, 14, 0, Math.PI * 2);
        ctx.fill();
      } else if (tile.type === 'chance') {
        ctx.fillStyle = tile.color;
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 8;
        ctx.font = '900 240px Georgia, serif';
        ctx.fillText('?', W * 0.5, 315);
        ctx.strokeText('?', W * 0.5, 315);
      } else if (tile.type === 'chest') {
        ctx.fillStyle = '#2563eb';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 7;
        ctx.fillRect(96, 242, 168, 92);
        ctx.strokeRect(96, 242, 168, 92);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.ellipse(W * 0.5, 240, 74, 24, 0, Math.PI, 0);
        ctx.fill();
        ctx.stroke();
      } else if (tile.type === 'tax' && tile.id === 38) {
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(W * 0.5, 275, 48, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(W * 0.5, 182);
        ctx.lineTo(W * 0.5 + 34, 212);
        ctx.lineTo(W * 0.5, 236);
        ctx.lineTo(W * 0.5 - 34, 212);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      if (ownerColor) {
        ctx.fillStyle = ownerColor;
        ctx.fillRect(10, 404, W - 20, 98);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(5, 404);
        ctx.lineTo(W - 5, 404);
        ctx.stroke();
      }

      if (bottomTxt && tile.type !== 'chance' && tile.type !== 'chest') {
        ctx.fillStyle = ownerColor ? '#000000' : '#111827';
        ctx.font = '900 42px Inter, Arial, sans-serif';
        ctx.fillText(bottomTxt, W * 0.5, 454, W - 24);
      }
    }

    if (isMortgaged) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
      ctx.fillRect(8, 8, W - 16, H - 16);
      ctx.translate(W * 0.5, H * 0.5);
      ctx.rotate(-0.34);
      const badgeW = Math.min(W * 0.92, 330);
      const badgeH = 58;
      ctx.fillStyle = '#991b1b';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 5;
      ctx.fillRect(-badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH);
      ctx.strokeRect(-badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH);
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 30px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MORTGAGED', 0, 1);
      ctx.restore();
    }

    return this.configureHighResTexture(new THREE.CanvasTexture(canvas));
  }

  buildBoard() {
    // Classic Monopoly Dark Outer Rim Frame
    const outerBoard = new THREE.Mesh(
      new THREE.BoxGeometry(18.8, 0.42, 18.8),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65 })
    );
    outerBoard.position.y = -0.14;
    outerBoard.receiveShadow = true;
    this._outerBoardMesh = outerBoard;
    this.scene.add(outerBoard);

    // Center Mint-Cream Pit (13.86 x 13.86)
    const centerPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(13.86, 13.86),
      new THREE.MeshBasicMaterial({ map: this.createCenterBoardTexture() })
    );
    centerPlane.rotation.x = -Math.PI / 2;
    centerPlane.position.y = 0.375;
    this.centerPlane = centerPlane;
    this.scene.add(centerPlane);

    // Share 3 tile geometries (corner, horizontal edge, vertical edge) and 1 side material across all 40 tiles
    const C = 2.28;
    const W = 1.54;
    this._sharedTileGeos = {
      corner: new THREE.BoxGeometry(C - 0.02, 0.54, C - 0.02),
      horiz: new THREE.BoxGeometry(W - 0.02, 0.54, C - 0.02),
      vert: new THREE.BoxGeometry(C - 0.02, 0.54, W - 0.02)
    };
    this._sharedTileSideMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });

    // 40 Perimeter Tiles (Rectangular side tiles + Square corners)
    window.BOARD_TILES.forEach((tile, idx) => {
      const layout = this.getTileLayout(idx);
      this.tileCoords.push(layout);

      const geo = layout.isCorner
        ? this._sharedTileGeos.corner
        : layout.side === 1 || layout.side === 3
        ? this._sharedTileGeos.vert
        : this._sharedTileGeos.horiz;
      const topTex = this.createTileTexture(tile, layout);
      const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.45 });
      const sMat = this._sharedTileSideMat;

      const mesh = new THREE.Mesh(geo, [sMat, sMat, topMat, sMat, sMat, sMat]);
      mesh.position.set(layout.x, 0.1, layout.z);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.userData = { tileIndex: idx, layout, topMat };

      this.scene.add(mesh);
      this.tileMeshes.push(mesh);

      // Container for 3D Green Houses, Red Hotels & Monopoly/Build Indicators
      const bGroup = new THREE.Group();
      bGroup.position.set(layout.x, 0.38, layout.z);
      this.scene.add(bGroup);
      this.buildingGroups.push(bGroup);
    });
  }

  toBrightOwnerBg(hex) {
    const brightMap = {
      '#22c55e': '#4ade80', // Bright Neon Green
      '#eab308': '#fde047', // Bright Lemon Yellow
      '#38bdf8': '#7dd3fc', // Bright Sky Cyan
      '#ef4444': '#fb7185', // Bright Coral Pink/Red
      '#a855f7': '#d8b4fe', // Bright Lavender
      '#ec4899': '#f9a8d4'  // Bright Rose
    };
    return brightMap[hex.toLowerCase()] || '#fde047';
  }

  getSharedBuildingMaterials() {
    if (!this._sharedHouseMats) {
      this._sharedHouseMats = {
        wall: new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.32 }),
        roof: new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.38 }),
        trim: new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0x854d0e, emissiveIntensity: 0.25 }),
        mort: new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.45, metalness: 0.1 })
      };
    }
    if (!this._sharedHotelMats) {
      this._sharedHotelMats = {
        wall: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28 }),
        roof: new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.35 }),
        gold: new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xca8a04, emissiveIntensity: 0.35 })
      };
    }
    if (!this._sharedIndicatorMats) {
      this._sharedIndicatorMats = {
        monopolyGold: new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xca8a04,
          emissiveIntensity: 0.45,
          roughness: 0.24,
          metalness: 0.55
        }),
        buildableGlow: new THREE.MeshStandardMaterial({
          color: 0x34d399,
          emissive: 0x10b981,
          emissiveIntensity: 0.72,
          roughness: 0.2,
          metalness: 0.25
        })
      };
    }
    return {
      house: this._sharedHouseMats,
      hotel: this._sharedHotelMats,
      indicator: this._sharedIndicatorMats
    };
  }

  getSharedBuildingGeometries() {
    if (!this._sharedBuildingGeos) {
      this._sharedBuildingGeos = {
        houseBody: new THREE.BoxGeometry(0.22, 0.20, 0.22),
        houseRoof: new THREE.ConeGeometry(0.17, 0.15, 4),
        houseChimney: new THREE.BoxGeometry(0.045, 0.10, 0.045),
        houseWin: new THREE.BoxGeometry(0.07, 0.07, 0.23),
        hotelBody: new THREE.BoxGeometry(0.68, 0.34, 0.30),
        hotelRoof: new THREE.CylinderGeometry(0.20, 0.20, 0.72, 3),
        hotelAwning: new THREE.BoxGeometry(0.24, 0.05, 0.36),
        hotelWinBand: new THREE.BoxGeometry(0.58, 0.08, 0.32),
        mortSide: new THREE.BoxGeometry(2.28 * 0.56, 0.04, 1.54 * 0.76),
        mortHoriz: new THREE.BoxGeometry(1.54 * 0.76, 0.04, 2.28 * 0.44),
        monopolyTrim: new THREE.BoxGeometry(1.44, 0.026, 0.06),
        buildBeacon: new THREE.OctahedronGeometry(0.115, 0)
      };
    }
    return this._sharedBuildingGeos;
  }

  getSharedTokenAssets() {
    if (!this._sharedTokenGeos) {
      this._sharedTokenGeos = {
        contactShadow: new THREE.CircleGeometry(0.35, 24),
        baseRim: new THREE.CylinderGeometry(0.285, 0.295, 0.03, 24),
        base: new THREE.CylinderGeometry(0.22, 0.28, 0.15, 20),
        stem: new THREE.CylinderGeometry(0.1, 0.18, 0.4, 20),
        head: new THREE.SphereGeometry(0.17, 20, 20)
      };
    }
    if (!this._sharedTokenMats) {
      this._sharedTokenMats = {
        contactShadow: new THREE.MeshBasicMaterial({
          color: 0x090d16,
          transparent: true,
          opacity: 0.55,
          depthWrite: false
        }),
        baseRim: new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 })
      };
    }
    return { geos: this._sharedTokenGeos, mats: this._sharedTokenMats };
  }

  updatePropertyVisuals(propertiesState, players, getRentFn, visualMeta = null) {
    const sharedMats = this.getSharedBuildingMaterials();
    const sharedGeos = this.getSharedBuildingGeometries();
    let visualChanged = false;

    window.BOARD_TILES.forEach((tile, idx) => {
      const state = propertiesState[idx];
      const mesh = this.tileMeshes[idx];
      const layout = this.tileCoords[idx];
      const bGroup = this.buildingGroups[idx];

      let ownerColor = null;
      let displayAmt = null;
      const isMortgaged = Boolean(state && state.mortgaged);
      if (state && state.ownerId) {
        const owner = players.find((p) => p.id === state.ownerId);
        if (owner) {
          ownerColor = isMortgaged ? '#64748b' : this.toBrightOwnerBg(owner.color);
          displayAmt = isMortgaged ? 0 : (getRentFn ? getRentFn(tile, state) : tile.price);
        }
      }

      const meta = visualMeta ? visualMeta[idx] : null;
      const isMonopoly = Boolean(meta?.isMonopoly && !isMortgaged);
      const canBuild = Boolean(meta?.canBuild && !isMortgaged);

      if (mesh && mesh.userData.topMat && !layout.isCorner) {
        const key = `${ownerColor || 'none'}-${displayAmt ?? 'base'}-${isMortgaged ? 'M' : 'A'}-${isMonopoly ? 'S' : 'N'}-${canBuild ? 'B' : '0'}`;
        if (mesh.userData.lastTexKey !== key) {
          mesh.userData.lastTexKey = key;
          if (mesh.userData.topMat.map) {
            try { mesh.userData.topMat.map.dispose(); } catch (_) {}
          }
          mesh.userData.topMat.map = this.createTileTexture(
            tile,
            layout,
            ownerColor,
            displayAmt,
            isMortgaged,
            isMonopoly,
            canBuild
          );
          mesh.userData.topMat.needsUpdate = true;
          visualChanged = true;
        }
      }

      const buildKey = state && state.ownerId
        ? `${state.ownerId}:${state.houses || 0}:${isMortgaged ? 1 : 0}:${isMonopoly ? 1 : 0}:${canBuild ? 1 : 0}`
        : 'empty';
      if (bGroup.userData.lastBuildKey === buildKey) {
        return;
      }
      bGroup.userData.lastBuildKey = buildKey;
      visualChanged = true;

      while (bGroup.children.length > 0) bGroup.remove(bGroup.children[0]);

      if (!state || !state.ownerId) return;

      const bandOffsets = [
        { bx: 0, bz: -layout.d * 0.385, alongX: true,  rotY: 0,           edgeDx: 0,    edgeDz: 0.23 },
        { bx: layout.w * 0.405, bz: 0,  alongX: false, rotY: Math.PI * 0.5, edgeDx: -0.21, edgeDz: 0 },
        { bx: 0, bz: -layout.d * 0.385, alongX: true,  rotY: 0,           edgeDx: 0,    edgeDz: 0.23 },
        { bx: -layout.w * 0.405, bz: 0, alongX: false, rotY: -Math.PI * 0.5, edgeDx: 0.21, edgeDz: 0 }
      ];
      const bPos = bandOffsets[layout.side] || bandOffsets[0];

      // 3D Monopoly metallic trim bar & Buildable emerald beacon (100% shared geometries/materials)
      if (tile.type === 'property' && isMonopoly && !isMortgaged) {
        const trimMesh = new THREE.Mesh(
          sharedGeos.monopolyTrim,
          canBuild ? sharedMats.indicator.buildableGlow : sharedMats.indicator.monopolyGold
        );
        trimMesh.position.set(bPos.bx + bPos.edgeDx, 0.015, bPos.bz + bPos.edgeDz);
        trimMesh.rotation.y = bPos.rotY;
        bGroup.add(trimMesh);

        if (canBuild) {
          const beacon = new THREE.Mesh(sharedGeos.buildBeacon, sharedMats.indicator.buildableGlow);
          const cornerShift = 0.58;
          beacon.position.set(
            bPos.bx + (bPos.alongX ? -cornerShift : 0),
            state.houses === 5 ? 0.58 : state.houses > 0 ? 0.46 : 0.22,
            bPos.bz + (bPos.alongX ? 0 : -cornerShift)
          );
          beacon.scale.set(0.85, 1.35, 0.85);
          bGroup.add(beacon);
        }
      }

      if (isMortgaged) {
        const isSide = layout.side === 1 || layout.side === 3;
        const cardMesh = new THREE.Mesh(
          isSide ? sharedGeos.mortSide : sharedGeos.mortHoriz,
          sharedMats.house.mort
        );
        cardMesh.position.set(0, 0.025, 0);
        cardMesh.rotation.y = 0.08;
        bGroup.add(cardMesh);
      }

      if (state.houses > 0 && state.houses < 5) {
        const { wall: wallMat, roof: roofMat, trim: trimMat } = sharedMats.house;

        for (let h = 0; h < state.houses; h++) {
          const shift = (h - (state.houses - 1) / 2) * 0.29;
          const house = new THREE.Group();

          const body = new THREE.Mesh(sharedGeos.houseBody, wallMat);
          body.position.y = 0.10;
          body.castShadow = true;

          const roof = new THREE.Mesh(sharedGeos.houseRoof, roofMat);
          roof.position.y = 0.27;
          roof.rotation.y = Math.PI * 0.25;
          roof.castShadow = true;

          const chimney = new THREE.Mesh(sharedGeos.houseChimney, roofMat);
          chimney.position.set(0.05, 0.29, 0.035);

          const win = new THREE.Mesh(sharedGeos.houseWin, trimMat);
          win.position.set(0, 0.11, 0);

          house.add(body, roof, chimney, win);
          house.rotation.y = bPos.rotY;
          house.position.set(
            bPos.bx + (bPos.alongX ? shift : 0),
            0,
            bPos.bz + (bPos.alongX ? 0 : shift)
          );
          bGroup.add(house);
        }
      } else if (state.houses === 5) {
        const hotel = new THREE.Group();
        const { wall: wallMat, roof: roofMat, gold: goldMat } = sharedMats.hotel;

        const mainBody = new THREE.Mesh(sharedGeos.hotelBody, wallMat);
        mainBody.position.y = 0.17;
        mainBody.castShadow = true;

        const roofPrism = new THREE.Mesh(sharedGeos.hotelRoof, roofMat);
        roofPrism.rotation.z = Math.PI * 0.5;
        roofPrism.position.y = 0.40;
        roofPrism.castShadow = true;

        const awning = new THREE.Mesh(sharedGeos.hotelAwning, goldMat);
        awning.position.set(0, 0.11, 0);

        const winBand = new THREE.Mesh(sharedGeos.hotelWinBand, goldMat);
        winBand.position.set(0, 0.23, 0);

        hotel.add(mainBody, roofPrism, awning, winBand);
        hotel.rotation.y = bPos.rotY;
        hotel.position.set(bPos.bx, 0, bPos.bz);
        bGroup.add(hotel);
      }
    });

    if (visualChanged) {
      this.requestRender();
    }
  }

  createBorderFrameGeometry(width, depth, thickness = 0.12) {
    const hw = width * 0.5;
    const hd = depth * 0.5;
    const ihw = Math.max(0.05, hw - thickness);
    const ihd = Math.max(0.05, hd - thickness);
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    shape.lineTo(hw, hd);
    shape.lineTo(-hw, hd);
    shape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(-ihw, -ihd);
    hole.lineTo(ihw, -ihd);
    hole.lineTo(ihw, ihd);
    hole.lineTo(-ihw, ihd);
    hole.closePath();
    shape.holes.push(hole);

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  getSharedDangerAssets() {
    if (!this._sharedDangerGeos) {
      const C = 2.24;
      const W = 1.50;
      const fillCorner = new THREE.PlaneGeometry(C, C);
      fillCorner.rotateX(-Math.PI / 2);
      const fillHoriz = new THREE.PlaneGeometry(W, C);
      fillHoriz.rotateX(-Math.PI / 2);
      const fillVert = new THREE.PlaneGeometry(C, W);
      fillVert.rotateX(-Math.PI / 2);

      this._sharedDangerGeos = {
        fillCorner,
        fillHoriz,
        fillVert,
        frameCorner: this.createBorderFrameGeometry(C, C, 0.13),
        frameHoriz: this.createBorderFrameGeometry(W, C, 0.115),
        frameVert: this.createBorderFrameGeometry(C, W, 0.115)
      };
    }
    if (!this._sharedDangerMats) {
      const makeFill = (color, opacity) => new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });
      const makeFrame = (color, opacity) => new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3
      });
      this._sharedDangerMats = {
        criticalFill: makeFill(0xef4444, 0.28),
        criticalFrame: makeFrame(0xf87171, 0.94),
        highFill: makeFill(0xf97316, 0.22),
        highFrame: makeFrame(0xfb923c, 0.88),
        warnFill: makeFill(0xf59e0b, 0.16),
        warnFrame: makeFrame(0xfbbf24, 0.78)
      };
    }
    return { geos: this._sharedDangerGeos, mats: this._sharedDangerMats };
  }

  createDangerBadgeSprite(item) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 112;
    const ctx = canvas.getContext('2d');

    const bg = item.severity === 'critical'
      ? 'rgba(127, 29, 29, 0.94)'
      : item.severity === 'high'
        ? 'rgba(124, 45, 18, 0.94)'
        : 'rgba(113, 63, 18, 0.92)';
    const border = item.severity === 'critical'
      ? '#f87171'
      : item.severity === 'high'
        ? '#fb923c'
        : '#facc15';
    const accent = item.severity === 'critical' ? '#fecaca' : '#fef08a';

    const r = 22;
    ctx.beginPath();
    ctx.moveTo(10 + r, 10);
    ctx.lineTo(310 - r, 10);
    ctx.quadraticCurveTo(310, 10, 310, 10 + r);
    ctx.lineTo(310, 102 - r);
    ctx.quadraticCurveTo(310, 102, 310 - r, 102);
    ctx.lineTo(10 + r, 102);
    ctx.quadraticCurveTo(10, 102, 10, 102 - r);
    ctx.lineTo(10, 10 + r);
    ctx.quadraticCurveTo(10, 10, 10 + r, 10);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 38px Inter, Arial, sans-serif';
    const topLabel = item.isJailTrap ? `🎲 ${item.steps}  JAIL` : `🎲 ${item.steps}  -$${item.rent}`;
    ctx.fillText(topLabel, 160, 44, 276);

    ctx.fillStyle = accent;
    ctx.font = '800 24px Inter, Arial, sans-serif';
    const subLabel = item.isLethal ? `${item.pct}% • LETHAL` : `${item.pct}% ODDS`;
    ctx.fillText(subLabel, 160, 80, 276);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 18;
    sprite.scale.set(1.55, 0.54, 1);
    return { sprite, tex, mat };
  }

  clearDangerZones() {
    if (Array.isArray(this._dangerBadgeSprites)) {
      this._dangerBadgeSprites.forEach((b) => {
        try { b.tex?.dispose(); } catch (_) {}
        try { b.mat?.dispose(); } catch (_) {}
      });
      this._dangerBadgeSprites = [];
    }
    if (this.dangerGroup) {
      while (this.dangerGroup.children.length > 0) {
        this.dangerGroup.remove(this.dangerGroup.children[0]);
      }
    }
  }

  updateDangerZones(dangerItems = []) {
    if (!this.dangerGroup) return;
    const list = Array.isArray(dangerItems) ? dangerItems : [];
    const key = list.map((d) => `${d.tileId}:${d.steps}:${d.rent}:${d.pct}:${d.severity}:${d.isLethal ? 1 : 0}:${d.isJailTrap ? 1 : 0}`).join('|');
    if (this._lastDangerKey === key) return;
    this._lastDangerKey = key;

    this.clearDangerZones();
    if (list.length === 0) {
      this.requestRender();
      return;
    }

    const { geos, mats } = this.getSharedDangerAssets();
    list.forEach((item) => {
      const layout = this.tileCoords[item.tileId];
      if (!layout) return;

      const isVert = !layout.isCorner && (layout.side === 1 || layout.side === 3);
      const fillGeo = layout.isCorner ? geos.fillCorner : isVert ? geos.fillVert : geos.fillHoriz;
      const frameGeo = layout.isCorner ? geos.frameCorner : isVert ? geos.frameVert : geos.frameHoriz;
      const fillMat = item.severity === 'critical'
        ? mats.criticalFill
        : item.severity === 'high'
          ? mats.highFill
          : mats.warnFill;
      const frameMat = item.severity === 'critical'
        ? mats.criticalFrame
        : item.severity === 'high'
          ? mats.highFrame
          : mats.warnFrame;

      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.position.set(layout.x, 0.382, layout.z);
      fillMesh.renderOrder = 6;
      this.dangerGroup.add(fillMesh);

      const frameMesh = new THREE.Mesh(frameGeo, frameMat);
      frameMesh.position.set(layout.x, 0.388, layout.z);
      frameMesh.renderOrder = 7;
      this.dangerGroup.add(frameMesh);

      const badge = this.createDangerBadgeSprite(item);
      badge.sprite.position.set(layout.x, item.hasHotel ? 1.15 : item.hasHouses ? 1.02 : 0.88, layout.z);
      this.dangerGroup.add(badge.sprite);
      this._dangerBadgeSprites.push(badge);
    });

    this.requestRender();
  }

  getTokenSlotCoords(pos, inJail, idx, totalPlayers) {
    const coord = this.tileCoords[pos] || { x: 0, z: 0 };
    if (pos === 10) {
      if (inJail) {
        const angle = (idx / Math.max(totalPlayers, 1)) * Math.PI * 2;
        const jailSpread = 0.22;
        return {
          x: coord.x + 0.30 + Math.cos(angle) * jailSpread,
          z: coord.z - 0.30 + Math.sin(angle) * jailSpread
        };
      }
      const visitingSlots = [
        { dx: -0.82, dz: -0.55 },
        { dx: -0.82, dz: 0.05 },
        { dx: -0.82, dz: 0.68 },
        { dx: -0.25, dz: 0.82 },
        { dx: 0.35, dz: 0.82 },
        { dx: 0.80, dz: 0.82 }
      ];
      const slot = visitingSlots[idx % visitingSlots.length];
      return { x: coord.x + slot.dx, z: coord.z + slot.dz };
    }
    const angle = (idx / Math.max(totalPlayers, 1)) * Math.PI * 2;
    const spread = 0.32;
    return {
      x: coord.x + Math.cos(angle) * spread,
      z: coord.z + Math.sin(angle) * spread
    };
  }

  syncTokens(players) {
    const tokenAssets = this.getSharedTokenAssets();
    let changed = false;

    this.tokenMeshes.forEach((mesh, id) => {
      if (!players.some((p) => p.id === id)) {
        try { mesh.userData?.mat?.dispose(); } catch (_) {}
        this.scene.remove(mesh);
        this.tokenMeshes.delete(id);
        changed = true;
      }
    });

    players.forEach((p, idx) => {
      let token = this.tokenMeshes.get(p.id);
      if (!token) {
        token = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: p.color, metalness: 0.3, roughness: 0.25 });
        const contactShadow = new THREE.Mesh(
          tokenAssets.geos.contactShadow,
          tokenAssets.mats.contactShadow
        );
        contactShadow.rotation.x = -Math.PI / 2;
        contactShadow.position.y = 0.002;

        const baseRim = new THREE.Mesh(tokenAssets.geos.baseRim, tokenAssets.mats.baseRim);
        baseRim.position.y = 0.015;

        const base = new THREE.Mesh(tokenAssets.geos.base, mat);
        base.position.y = 0.095;
        const stem = new THREE.Mesh(tokenAssets.geos.stem, mat);
        stem.position.y = 0.34;
        const head = new THREE.Mesh(tokenAssets.geos.head, mat);
        head.position.y = 0.6;
        base.castShadow = stem.castShadow = head.castShadow = true;
        token.add(contactShadow, baseRim, base, stem, head);
        token.userData.mat = mat;
        token.userData.contactShadow = contactShadow;
        token.userData.color = p.color;
        token.userData.stepQueue = [];
        token.userData.activeHop = null;
        this.scene.add(token);
        this.tokenMeshes.set(p.id, token);
        changed = true;
      } else if (token.userData.mat && token.userData.color !== p.color) {
        token.userData.mat.color.set(p.color);
        token.userData.color = p.color;
        changed = true;
      }

      token.visible = !p.bankrupt;
      const dest = this.getTokenSlotCoords(p.pos, p.inJail, idx, players.length);

      if (!token.userData.initialized) {
        token.position.set(dest.x, 0.37, dest.z);
        token.userData.initialized = true;
        token.userData.boardPos = p.pos;
        token.userData.wasInJail = Boolean(p.inJail);
        token.userData.stepQueue = [];
        token.userData.activeHop = null;
        return;
      }

      const prevPos = token.userData.boardPos ?? p.pos;
      const jailChanged = Boolean(p.inJail) !== Boolean(token.userData.wasInJail);
      const pred = token.userData.predictedPath;
      const predFresh = pred && Date.now() - pred.startedAt < 5500;

      // If we already pre-queued the full smooth forward walk from rollEvent, ignore intermediate step updates
      // that lie along the exact predicted path so the pawn never double-hops or stutters on jittery networks.
      if (predFresh && !p.inJail && !jailChanged) {
        const offsetFromStart = (p.pos - pred.fromPos + 40) % 40;
        if (offsetFromStart <= pred.steps) {
          if (offsetFromStart === pred.steps) {
            token.userData.predictedPath = null;
          }
          return;
        }
        // Position diverged (e.g. Chance teleport or Go To Jail) — clear prediction and sync normally
        token.userData.predictedPath = null;
      }

      if (p.pos !== prevPos || jailChanged) {
        if (!Array.isArray(token.userData.stepQueue)) token.userData.stepQueue = [];
        const queueTailPos = token.userData.stepQueue.length > 0
          ? token.userData.stepQueue[token.userData.stepQueue.length - 1].pos
          : prevPos;
        const fwd = (p.pos - queueTailPos + 40) % 40;

        if (!p.inJail && !jailChanged && fwd >= 1 && fwd <= 12) {
          for (let step = 1; step <= fwd; step++) {
            const tilePos = (queueTailPos + step) % 40;
            const slot = this.getTokenSlotCoords(tilePos, false, idx, players.length);
            token.userData.stepQueue.push({ pos: tilePos, x: slot.x, z: slot.z });
          }
        } else {
          token.userData.stepQueue = [{ pos: p.pos, x: dest.x, z: dest.z }];
          token.userData.activeHop = null;
        }
        token.userData.boardPos = p.pos;
        token.userData.wasInJail = Boolean(p.inJail);
        changed = true;
      } else if (!token.userData.activeHop && (!token.userData.stepQueue || token.userData.stepQueue.length === 0)) {
        if (Math.hypot(token.position.x - dest.x, token.position.z - dest.z) > 0.02) {
          token.userData.targetPos = new THREE.Vector3(dest.x, 0.37, dest.z);
          changed = true;
        }
      }
    });

    if (changed) {
      this.requestRender();
    }
  }

  queuePredictedPawnMove(playerId, fromPos, steps, players) {
    if (!playerId || !steps || steps <= 0 || !Array.isArray(players)) return;
    const idx = players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;
    const token = this.tokenMeshes.get(playerId);
    if (!token) return;

    const toPos = (fromPos + steps) % 40;
    const curPos = token.userData.stepQueue?.length > 0
      ? token.userData.stepQueue[token.userData.stepQueue.length - 1].pos
      : (token.userData.boardPos ?? fromPos);
    const remainingFwd = (toPos - curPos + 40) % 40;

    if (remainingFwd >= 1 && remainingFwd <= 12) {
      if (!Array.isArray(token.userData.stepQueue)) token.userData.stepQueue = [];
      for (let s = 1; s <= remainingFwd; s++) {
        const tilePos = (curPos + s) % 40;
        const slot = this.getTokenSlotCoords(tilePos, false, idx, players.length);
        token.userData.stepQueue.push({ pos: tilePos, x: slot.x, z: slot.z });
      }
      token.userData.boardPos = toPos;
      token.userData.wasInJail = false;
      token.userData.predictedPath = {
        fromPos,
        toPos,
        steps,
        startedAt: Date.now()
      };
      this.requestRender();
    }
  }

  createDieFaceTexture(num) {
    const scale = this.getBoardTexScale('dice');
    const c = document.createElement('canvas');
    c.width = Math.round(128 * scale);
    c.height = Math.round(128 * scale);
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 120, 120);

    ctx.fillStyle = num === 1 ? '#dc2626' : '#111827';
    const pips = {
      1: [[64, 64]],
      2: [[36, 36], [92, 92]],
      3: [[34, 34], [64, 64], [94, 94]],
      4: [[36, 36], [92, 36], [36, 92], [92, 92]],
      5: [[36, 36], [92, 36], [64, 64], [36, 92], [92, 92]],
      6: [[36, 32], [92, 32], [36, 64], [92, 64], [36, 96], [92, 96]]
    };
    (pips[num] || []).forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
    });
    return this.configureHighResTexture(new THREE.CanvasTexture(c));
  }

  buildCenterCardDecks() {
    const scale = this.getBoardTexScale('deck');
    const cardW = 2.95;
    const cardD = 1.92;
    const cardH = 0.028;
    const layers = 10;

    // Share one BoxGeometry and one edge material across all 20 stacked card slices
    this._deckSliceGeo = new THREE.BoxGeometry(cardW, cardH, cardD);
    this._deckSideMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    this._deckTopMats = [];

    const createStack = (isChest) => {
      const group = new THREE.Group();

      // Top card face canvas matching the board deck artwork
      const c = document.createElement('canvas');
      c.width = Math.round(512 * scale);
      c.height = Math.round(320 * scale);
      const ctx = c.getContext('2d');
      ctx.scale(scale, scale);
      ctx.fillStyle = isChest ? '#3b82f6' : '#f97316';
      ctx.fillRect(0, 0, 512, 320);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(16, 16, 480, 288);
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (isChest) {
        ctx.fillRect(196, 92, 120, 68);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(244, 114, 24, 18);
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.font = '900 155px Georgia, serif';
        ctx.fillText('?', 256, 132);
      }
      ctx.font = '800 28px Georgia, serif';
      ctx.fillText(isChest ? 'COMMUNITY CHEST' : 'CHANCE', 256, 248);
      const topTex = this.configureHighResTexture(new THREE.CanvasTexture(c));

      const sideMat = this._deckSideMat;
      const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.35 });
      this._deckTopMats.push(topMat);

      for (let i = 0; i < layers; i++) {
        const isTop = i === layers - 1;
        const mats = isTop
          ? [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
          : sideMat;
        const slice = new THREE.Mesh(this._deckSliceGeo, mats);
        slice.position.y = i * cardH + cardH * 0.5;
        slice.position.x = (i % 2 === 0 ? 1 : -1) * 0.012;
        slice.rotation.y = ((i - layers * 0.5) * 0.008);
        slice.castShadow = true;
        slice.receiveShadow = true;
        group.add(slice);
      }

      if (isChest) {
        group.position.set(-3.65, 0.376, -3.60);
      } else {
        group.position.set(3.62, 0.376, 3.55);
      }
      group.rotation.y = Math.PI / 4;
      this.scene.add(group);
      return group;
    };

    this.deckStacks = [createStack(true), createStack(false)];
  }

  buildDice() {
    const faceOrder = [3, 4, 1, 6, 2, 5];
    const mats = faceOrder.map(
      (n) => new THREE.MeshStandardMaterial({ map: this.createDieFaceTexture(n), roughness: 0.3 })
    );
    const geo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    this._diceGeo = geo;
    this._diceMats = mats;

    for (let i = 0; i < 2; i++) {
      const die = new THREE.Mesh(geo, mats);
      die.position.set(i === 0 ? -1.1 : 1.1, 0.85, 2.2);
      die.castShadow = true;
      this.scene.add(die);
      this.diceMeshes.push(die);
    }
  }

  playCardDrawAnimation(deckType, title, text) {
    // Remove and dispose any existing animated card mesh
    if (this.cardAnim && this.cardAnim.mesh) {
      this.disposeCardAnimMesh(this.cardAnim.mesh);
      this.cardAnim = null;
    }

    const isChest = deckType === 'chest';
    const scale = this.getBoardTexScale('card');
    // Deck origins on the board surface matching the drawn deck slots:
    // Community Chest is top-left (-3.55, 0.42, -3.50); Chance is bottom-right (3.45, 0.42, 3.40)
    const startPos = isChest
      ? new THREE.Vector3(-3.55, 0.44, -3.50)
      : new THREE.Vector3(3.45, 0.44, 3.40);

    // Authentic Printed Card Back (Blue Community Chest illustration or Orange Chance '?')
    const backCanvas = document.createElement('canvas');
    backCanvas.width = Math.round(512 * scale);
    backCanvas.height = Math.round(320 * scale);
    const bctx = backCanvas.getContext('2d');
    bctx.scale(scale, scale);
    bctx.fillStyle = isChest ? '#2563eb' : '#f97316';
    bctx.fillRect(0, 0, 512, 320);
    bctx.strokeStyle = '#ffffff';
    bctx.lineWidth = 8;
    bctx.setLineDash([12, 8]);
    bctx.strokeRect(16, 16, 480, 288);
    bctx.setLineDash([]);
    bctx.fillStyle = '#ffffff';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    if (isChest) {
      bctx.fillRect(196, 95, 120, 68);
      bctx.fillStyle = '#facc15';
      bctx.fillRect(244, 118, 24, 18);
      bctx.fillStyle = '#ffffff';
    } else {
      bctx.font = '900 155px Georgia, serif';
      bctx.fillText('?', 256, 134);
    }
    bctx.font = '800 30px Georgia, serif';
    bctx.fillText(isChest ? 'COMMUNITY CHEST' : 'CHANCE', 256, 250);
    const backTex = this.configureHighResTexture(new THREE.CanvasTexture(backCanvas));

    // Authentic Printed Cream Monopoly Card Front
    const frontCanvas = document.createElement('canvas');
    frontCanvas.width = Math.round(512 * scale);
    frontCanvas.height = Math.round(320 * scale);
    const fctx = frontCanvas.getContext('2d');
    fctx.scale(scale, scale);
    fctx.fillStyle = '#fbf8e8';
    fctx.fillRect(0, 0, 512, 320);
    fctx.strokeStyle = isChest ? '#1d4ed8' : '#c2410c';
    fctx.lineWidth = 10;
    fctx.strokeRect(14, 14, 484, 292);

    fctx.fillStyle = isChest ? '#1d4ed8' : '#c2410c';
    fctx.font = '900 28px Georgia, serif';
    fctx.textAlign = 'center';
    fctx.fillText(isChest ? 'COMMUNITY CHEST' : 'CHANCE', 256, 54);

    // Wrap instruction text cleanly
    fctx.fillStyle = '#111827';
    fctx.font = '700 26px Inter, sans-serif';
    const words = text.split(' ');
    const lines = [];
    let cur = '';
    words.forEach((w) => {
      if ((cur + ' ' + w).trim().length > 28) {
        lines.push(cur.trim());
        cur = w;
      } else {
        cur = (cur + ' ' + w).trim();
      }
    });
    if (cur) lines.push(cur);
    lines.slice(0, 4).forEach((ln, i) => {
      fctx.fillText(ln, 256, 132 + i * 36);
    });
    const frontTex = this.configureHighResTexture(new THREE.CanvasTexture(frontCanvas));

    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const topFrontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.35 });
    const botBackMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.35 });

    // BoxGeometry faces: +X, -X, +Y (front), -Y (back), +Z, -Z
    const cardGeo = new THREE.BoxGeometry(3.2, 0.04, 2.05);
    const cardMesh = new THREE.Mesh(cardGeo, [edgeMat, edgeMat, topFrontMat, botBackMat, edgeMat, edgeMat]);
    cardMesh.position.copy(startPos);
    // Start face-down (flipped on X by PI) and angled at -45deg like the board deck
    cardMesh.rotation.set(Math.PI, -Math.PI / 4, 0);
    cardMesh.castShadow = true;
    this.scene.add(cardMesh);

    this.cardAnim = {
      mesh: cardMesh,
      startPos,
      endPos: new THREE.Vector3(0, 6.2, 1.4),
      progress: 0,
      holdTimer: 0
    };
    this.requestRender();
  }

  getDieFaceRotation(num) {
    const faceRotations = {
      1: { x: 0, z: 0 },
      6: { x: Math.PI, z: 0 },
      2: { x: -Math.PI / 2, z: 0 },
      5: { x: Math.PI / 2, z: 0 },
      3: { x: 0, z: Math.PI / 2 },
      4: { x: 0, z: -Math.PI / 2 }
    };
    return faceRotations[num] || faceRotations[1];
  }

  startOptimisticDiceRoll() {
    // Immediate 0ms dice toss while waiting for host's authoritative roll result
    this.diceAnim = {
      mode: 'optimistic',
      elapsed: 0,
      maxDuration: 3.2,
      progress: 0,
      targets: [this.getDieFaceRotation(1), this.getDieFaceRotation(1)]
    };
    this.requestRender();
  }

  cancelOptimisticDiceRoll() {
    if (this.diceAnim && this.diceAnim.mode === 'optimistic') {
      this.diceMeshes.forEach((die) => {
        die.position.y = 0.85;
      });
      this.diceAnim = null;
      this.requestRender();
    }
  }

  landDiceVisual(d1, d2) {
    const targets = [this.getDieFaceRotation(d1), this.getDieFaceRotation(d2)];
    if (this.diceAnim && this.diceAnim.mode === 'optimistic') {
      // Seamlessly finish the already-tumbling dice onto the authoritative faces in ~210ms
      this.diceAnim = {
        mode: 'settle',
        progress: 0.45,
        speed: 2.75,
        targets
      };
      this.requestRender();
      return;
    }
    this.rollDiceVisual(d1, d2);
  }

  rollDiceVisual(d1, d2) {
    this.diceAnim = {
      mode: 'full',
      progress: 0,
      speed: 2.7,
      targets: [this.getDieFaceRotation(d1), this.getDieFaceRotation(d2)]
    };
    this.requestRender();
  }

  updateCamera() {
    const { radius, theta, phi } = this.camSpherical;
    this.camera.position.x = this.camTarget.x + radius * Math.sin(phi) * Math.cos(theta);
    this.camera.position.y = this.camTarget.y + radius * Math.cos(phi);
    this.camera.position.z = this.camTarget.z + radius * Math.sin(phi) * Math.sin(theta);
    this.camera.lookAt(this.camTarget);
    this.requestRender();
  }

  computeFullBoardRadius() {
    const boardSpan = 18.8;
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const minFov = Math.min(vFov, hFov);
    return Math.max(26, Math.min(46, (boardSpan * 0.60) / Math.tan(minFov / 2)));
  }

  highlightLandingTile(tileIndex, colorHex = '#38bdf8') {
    const layout = this.tileCoords[tileIndex];
    if (!layout) return;

    if (this._landingGlow) {
      this.scene.remove(this._landingGlow.mesh);
      this._landingGlow.geo.dispose();
      this._landingGlow.mat.dispose();
      this._landingGlow = null;
    }

    const geo = new THREE.PlaneGeometry(layout.w + 0.14, layout.d + 0.14);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(layout.x, 0.382, layout.z);
    this.scene.add(mesh);

    this._landingGlow = { mesh, geo, mat, age: 0 };
    this.requestRender();
  }

  spawnFloatingCash(tileIndex, deltaAmount) {
    if (!deltaAmount || deltaAmount === 0) return;
    const layout = this.tileCoords[tileIndex] || { x: 0, z: 0 };
    const isGain = deltaAmount > 0;
    const label = `${isGain ? '+' : '-'}$${Math.abs(Math.round(deltaAmount))}`;

    const scale = this.getBoardTexScale('ui');
    const c = document.createElement('canvas');
    c.width = Math.round(320 * scale);
    c.height = Math.round(110 * scale);
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    ctx.font = '900 54px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Crisp dark pill background for readability against any tile color
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(24, 16, 272, 78, 22);
    ctx.fill();
    ctx.strokeStyle = isGain ? '#4ade80' : '#f87171';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.fillStyle = isGain ? '#4ade80' : '#f87171';
    ctx.fillText(label, 160, 56);

    const tex = this.configureHighResTexture(new THREE.CanvasTexture(c));
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 1 });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(layout.x, 1.35, layout.z);
    sprite.scale.set(2.35, 0.82, 1);
    this.scene.add(sprite);

    if (!this.floatingPopups) this.floatingPopups = [];
    this.floatingPopups.push({ sprite, mat, tex, age: 0 });
    this.requestRender();
  }

  startFollowPawn(playerId) {
    if (!playerId) return;
    if (this._followRestoreTimer) {
      clearTimeout(this._followRestoreTimer);
      this._followRestoreTimer = null;
    }
    if (!this._savedFollowCam) {
      this._savedFollowCam = {
        spherical: { ...this.camSpherical },
        target: this.camTarget.clone()
      };
    }
    this.followPawnId = playerId;
    this.goalSpherical = null;
    this.goalTarget = null;
    this.requestRender();
  }

  stopFollowPawn(restoreDelayMs = 650) {
    if (!this.followPawnId && !this._savedFollowCam) return;
    if (this._followRestoreTimer) {
      clearTimeout(this._followRestoreTimer);
    }
    this._followRestoreTimer = setTimeout(() => {
      this.followPawnId = null;
      this._followRestoreTimer = null;
      if (this._savedFollowCam) {
        this.goalSpherical = { ...this._savedFollowCam.spherical };
        this.goalTarget = this._savedFollowCam.target.clone();
        this._savedFollowCam = null;
        this.requestRender();
      }
    }, restoreDelayMs);
  }

  focusOnPlayer(player) {
    if (!player) return;
    const coord = this.tileCoords[player.pos] || { x: 0, z: 0 };
    this.goalTarget = new THREE.Vector3(coord.x, 0, coord.z);
    this.goalSpherical = {
      radius: 13.5,
      theta: this.camSpherical.theta,
      phi: Math.min(this.camSpherical.phi, 0.58)
    };
    this.requestRender();
  }

  focusOnTile(tileId) {
    const coord = this.tileCoords[tileId];
    if (!coord) return;
    this.goalTarget = new THREE.Vector3(coord.x, 0, coord.z);
    this.goalSpherical = {
      radius: 14.5,
      theta: this.camSpherical.theta,
      phi: Math.min(this.camSpherical.phi, 0.58)
    };
    this.requestRender();
  }

  reloadGraphics(recreateContext = true) {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this.cardAnim && this.cardAnim.mesh) {
      this.disposeCardAnimMesh(this.cardAnim.mesh);
      this.cardAnim = null;
    }
    if (this._outerBoardMesh) {
      this.scene.remove(this._outerBoardMesh);
      try { this._outerBoardMesh.geometry?.dispose(); } catch (_) {}
      try { this._outerBoardMesh.material?.dispose(); } catch (_) {}
      this._outerBoardMesh = null;
    }
    if (this.centerPlane) {
      this.scene.remove(this.centerPlane);
      this.centerPlane.geometry?.dispose();
      this.centerPlane.material?.map?.dispose();
      this.centerPlane.material?.dispose();
      this.centerPlane = null;
    }
    if (this._turnIndicatorMesh) {
      this.scene.remove(this._turnIndicatorMesh);
      this._turnIndicatorMesh.geometry?.dispose();
      this._turnIndicatorMesh.material?.map?.dispose();
      this._turnIndicatorMesh.material?.dispose();
      this._turnIndicatorMesh = null;
      this._turnIndicatorCacheKey = null;
    }
    if (this._landingGlow) {
      this.scene.remove(this._landingGlow.mesh);
      this._landingGlow.geo?.dispose();
      this._landingGlow.mat?.dispose();
      this._landingGlow = null;
    }
    if (Array.isArray(this.floatingPopups)) {
      this.floatingPopups.forEach((fp) => {
        this.scene.remove(fp.sprite);
        fp.tex?.dispose();
        fp.mat?.dispose();
      });
      this.floatingPopups = [];
    }
    this.diceAnim = null;
    this.followPawnId = null;
    this._savedFollowCam = null;

    this.clearDangerZones();
    this._lastDangerKey = '';
    if (this._sharedDangerGeos) {
      Object.values(this._sharedDangerGeos).forEach((g) => { try { g?.dispose(); } catch (_) {} });
      this._sharedDangerGeos = null;
    }
    if (this._sharedDangerMats) {
      Object.values(this._sharedDangerMats).forEach((m) => { try { m?.dispose(); } catch (_) {} });
      this._sharedDangerMats = null;
    }
    if (this.dangerGroup) {
      this.scene.remove(this.dangerGroup);
      this.dangerGroup = new THREE.Group();
      this.scene.add(this.dangerGroup);
    }

    this.tileMeshes.forEach((m) => {
      if (m.userData?.topMat?.map) m.userData.topMat.map.dispose();
      if (m.userData?.topMat) m.userData.topMat.dispose();
      this.scene.remove(m);
    });
    if (this._sharedTileGeos) {
      Object.values(this._sharedTileGeos).forEach((g) => { try { g?.dispose(); } catch (_) {} });
      this._sharedTileGeos = null;
    }
    if (this._sharedTileSideMat) {
      try { this._sharedTileSideMat.dispose(); } catch (_) {}
      this._sharedTileSideMat = null;
    }
    if (this._sharedBuildingGeos) {
      Object.values(this._sharedBuildingGeos).forEach((g) => { try { g?.dispose(); } catch (_) {} });
      this._sharedBuildingGeos = null;
    }
    [this._sharedHouseMats, this._sharedHotelMats, this._sharedIndicatorMats, this._sharedTokenMats].forEach((bag) => {
      if (!bag) return;
      Object.values(bag).forEach((m) => { try { m?.dispose(); } catch (_) {} });
    });
    this._sharedHouseMats = null;
    this._sharedHotelMats = null;
    this._sharedIndicatorMats = null;
    this._sharedTokenMats = null;
    if (this._sharedTokenGeos) {
      Object.values(this._sharedTokenGeos).forEach((g) => { try { g?.dispose(); } catch (_) {} });
      this._sharedTokenGeos = null;
    }
    this.tokenMeshes.forEach((t) => {
      try { t.userData?.mat?.dispose(); } catch (_) {}
      this.scene.remove(t);
    });
    if (this._deckSliceGeo) {
      try { this._deckSliceGeo.dispose(); } catch (_) {}
      this._deckSliceGeo = null;
    }
    if (this._deckSideMat) {
      try { this._deckSideMat.dispose(); } catch (_) {}
      this._deckSideMat = null;
    }
    if (Array.isArray(this._deckTopMats)) {
      this._deckTopMats.forEach((m) => {
        try { m?.map?.dispose(); } catch (_) {}
        try { m?.dispose(); } catch (_) {}
      });
      this._deckTopMats = [];
    }
    if (this._diceGeo) {
      try { this._diceGeo.dispose(); } catch (_) {}
      this._diceGeo = null;
    }
    if (Array.isArray(this._diceMats)) {
      this._diceMats.forEach((m) => {
        try { m?.map?.dispose(); } catch (_) {}
        try { m?.dispose(); } catch (_) {}
      });
      this._diceMats = [];
    }
    this.buildingGroups.forEach((g) => this.scene.remove(g));
    this.diceMeshes.forEach((d) => this.scene.remove(d));

    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }

    this.tileMeshes = [];
    this.tileCoords = [];
    this.ownerStrips = [];
    this.buildingGroups = [];
    this.tokenMeshes.clear();
    this.diceMeshes = [];

    const ctxLost = Boolean(this.renderer?.getContext?.()?.isContextLost?.());
    if (recreateContext || ctxLost) {
      this.initWebGLRenderer();
      this.bindControls();
    } else {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.renderer.setPixelRatio(this.getTargetPixelRatio());
    }

    this.initLights();
    this.buildBoard();
    this.buildCenterCardDecks();
    this.buildDice();
    this.resetCamera(false, false);
    this.requestRender();
    if (typeof this.onGraphicsReloaded === 'function') {
      this.onGraphicsReloaded();
    }
  }

  setTurnIndicator(text, colorHex = '#38bdf8', visible = true) {
    if (!visible || !text) {
      if (this._turnIndicatorMesh) {
        this.scene.remove(this._turnIndicatorMesh);
        this._turnIndicatorMesh.geometry?.dispose();
        this._turnIndicatorMesh.material?.map?.dispose();
        this._turnIndicatorMesh.material?.dispose();
        this._turnIndicatorMesh = null;
        this.requestRender();
      }
      this._turnIndicatorCacheKey = null;
      return;
    }

    const cacheKey = `${text}::${colorHex}`;
    if (this._turnIndicatorMesh && this._turnIndicatorCacheKey === cacheKey) {
      if (!this._turnIndicatorMesh.visible) {
        this._turnIndicatorMesh.visible = true;
        this.requestRender();
      }
      return;
    }

    if (this._turnIndicatorMesh) {
      this.scene.remove(this._turnIndicatorMesh);
      this._turnIndicatorMesh.geometry?.dispose();
      this._turnIndicatorMesh.material?.map?.dispose();
      this._turnIndicatorMesh.material?.dispose();
      this._turnIndicatorMesh = null;
    }

    const scale = this.getBoardTexScale('ui');
    const logicalW = 768;
    const logicalH = 128;
    const c = document.createElement('canvas');
    c.width = Math.round(logicalW * scale);
    c.height = Math.round(logicalH * scale);
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    ctx.clearRect(0, 0, logicalW, logicalH);

    // Pill background on board
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = colorHex || '#38bdf8';
    ctx.lineWidth = 6;
    const padX = 14;
    const padY = 12;
    const r = 46;
    const w = logicalW - padX * 2;
    const h = logicalH - padY * 2;
    ctx.beginPath();
    ctx.roundRect(padX, padY, w, h, r);
    ctx.fill();
    ctx.stroke();

    // Colored status dot on left
    ctx.fillStyle = colorHex || '#38bdf8';
    ctx.beginPath();
    ctx.arc(padX + 44, logicalH * 0.5, 16, 0, Math.PI * 2);
    ctx.fill();

    // Turn label text
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 34px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = String(text).length > 34 ? String(text).slice(0, 33) + '…' : String(text);
    ctx.fillText(label, logicalW * 0.5 + 18, logicalH * 0.5 + 1);

    const tex = this.configureHighResTexture(new THREE.CanvasTexture(c));

    const geo = new THREE.PlaneGeometry(5.6, 0.93);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, 0.39, 5.15);

    this.scene.add(mesh);
    this._turnIndicatorMesh = mesh;
    this._turnIndicatorCacheKey = cacheKey;
    this.requestRender();
  }

  resetCamera(topDown = false, smooth = true) {
    // theta = Math.PI * 0.5 aligns the board upright with GO in bottom-right,
    // IN JAIL in bottom-left, FREE PARKING in top-left, GO TO JAIL in top-right!
    const targetPhi = topDown ? 0.05 : 0.44;
    const targetRadius = this.computeFullBoardRadius();
    const nextSpherical = { radius: targetRadius, theta: Math.PI * 0.5, phi: targetPhi };
    const nextTarget = new THREE.Vector3(0, 0, 0);

    if (smooth) {
      this.goalSpherical = nextSpherical;
      this.goalTarget = nextTarget;
      this.requestRender();
    } else {
      this.goalSpherical = null;
      this.goalTarget = null;
      this.camSpherical = nextSpherical;
      this.camTarget.copy(nextTarget);
      this.updateCamera();
    }
  }

  getCursorBoardIntersection() {
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);
    const hitPoint = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.boardPlane, hitPoint) ? hitPoint : null;
  }

  panByScreenDelta(dx, dy) {
    const panSpeed = this.camSpherical.radius * 0.0014;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    this.camTarget.addScaledVector(right, -dx * panSpeed);
    this.camTarget.addScaledVector(forward, dy * panSpeed);
    this.camTarget.x = Math.max(-11, Math.min(11, this.camTarget.x));
    this.camTarget.z = Math.max(-11, Math.min(11, this.camTarget.z));
    this.updateCamera();
  }

  zoomAtScreenPoint(clientX, clientY, scaleRatio) {
    this.followPawnId = null;
    this._savedFollowCam = null;
    this.goalSpherical = null;
    this.goalTarget = null;

    this.mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
    this.mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;
    const beforeHit = this.getCursorBoardIntersection();

    this.camSpherical.radius = Math.max(6.5, Math.min(48, this.camSpherical.radius * scaleRatio));
    this.updateCamera();

    if (beforeHit && scaleRatio < 1) {
      const afterHit = this.getCursorBoardIntersection();
      if (afterHit) {
        const shift = beforeHit.clone().sub(afterHit);
        this.camTarget.add(shift);
        this.camTarget.x = Math.max(-11, Math.min(11, this.camTarget.x));
        this.camTarget.z = Math.max(-11, Math.min(11, this.camTarget.z));
        this.updateCamera();
      }
    }
  }

  bindControls() {
    const dom = this.renderer.domElement;
    if (this._boundDom === dom) return;
    this._boundDom = dom;
    dom.style.touchAction = 'none';
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('mousedown', (e) => {
      this.followPawnId = null;
      this._savedFollowCam = null;
      this.goalSpherical = null;
      this.goalTarget = null;
      this.prevMouse = { x: e.clientX, y: e.clientY };
      if (e.button === 2 || e.shiftKey) {
        this.isPanning = true;
      } else {
        this.isDragging = true;
      }
    });

    dom.addEventListener('dblclick', (e) => {
      this.mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
      const pt = this.getCursorBoardIntersection();
      if (pt) {
        this.goalTarget = new THREE.Vector3(
          Math.max(-10, Math.min(10, pt.x)),
          0,
          Math.max(-10, Math.min(10, pt.z))
        );
        this.goalSpherical = { radius: 10.5, theta: this.camSpherical.theta, phi: Math.min(this.camSpherical.phi, 0.55) };
        this.requestRender();
      }
    });

    if (!this._windowControlsBound) {
      this._windowControlsBound = true;
      window.addEventListener('mouseup', () => {
        this.isDragging = false;
        this.isPanning = false;
      });
      window.addEventListener('mousemove', (e) => {
        this.mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
        this.mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

        const dx = e.clientX - this.prevMouse.x;
        const dy = e.clientY - this.prevMouse.y;
        this.prevMouse = { x: e.clientX, y: e.clientY };

        if (this.isDragging) {
          this.camSpherical.theta -= dx * 0.007;
          this.camSpherical.phi = Math.max(0.05, Math.min(1.38, this.camSpherical.phi - dy * 0.007));
          this.updateCamera();
        } else if (this.isPanning) {
          this.panByScreenDelta(dx, dy);
        } else {
          this.scheduleHoverCheck();
        }
      });
      window.addEventListener('resize', () => {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setPixelRatio(this.getTargetPixelRatio());
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.requestRender();
      });
    }

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
      this.zoomAtScreenPoint(e.clientX, e.clientY, zoomFactor);
    }, { passive: false });

    // Touchscreen Gestures: 1-finger pan/rotate + 2-finger pinch zoom + double-tap focus
    const prevTapTime = this.touchState?.lastTapTime || 0;
    this.touchState = {
      prevDist: 0,
      prevMid: null,
      prevSingle: null,
      startSingle: null,
      moved: false,
      lastTapTime: prevTapTime
    };

    const getTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    const getTouchMid = (t1, t2) => ({ x: (t1.clientX + t2.clientX) * 0.5, y: (t1.clientY + t2.clientY) * 0.5 });

    dom.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.followPawnId = null;
      this._savedFollowCam = null;
      this.goalSpherical = null;
      this.goalTarget = null;
      this.panVelocity.set(0, 0);
      this.rotVelocity.theta = 0;
      this.rotVelocity.phi = 0;

      if (e.touches.length === 1) {
        const t = e.touches[0];
        this.touchState.prevSingle = { x: t.clientX, y: t.clientY };
        this.touchState.startSingle = { x: t.clientX, y: t.clientY };
        this.touchState.moved = false;
        this.touchState.prevDist = 0;
      } else if (e.touches.length === 2) {
        this.touchState.prevSingle = null;
        this.touchState.moved = true;
        this.touchState.prevDist = getTouchDist(e.touches[0], e.touches[1]);
        this.touchState.prevMid = getTouchMid(e.touches[0], e.touches[1]);
      }
    }, { passive: false });

    dom.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (e.touches.length === 1 && this.touchState.prevSingle) {
        const t = e.touches[0];
        const dx = t.clientX - this.touchState.prevSingle.x;
        const dy = t.clientY - this.touchState.prevSingle.y;
        this.touchState.prevSingle = { x: t.clientX, y: t.clientY };

        if (
          this.touchState.startSingle &&
          Math.hypot(t.clientX - this.touchState.startSingle.x, t.clientY - this.touchState.startSingle.y) > 8
        ) {
          this.touchState.moved = true;
        }

        if (this.touchOneFingerMode === 'pan') {
          this.panByScreenDelta(dx * 1.15, dy * 1.15);
          this.panVelocity.set(dx * 0.65, dy * 0.65);
        } else {
          this.camSpherical.theta -= dx * 0.008;
          this.camSpherical.phi = Math.max(0.05, Math.min(1.38, this.camSpherical.phi - dy * 0.008));
          this.rotVelocity.theta = -dx * 0.004;
          this.rotVelocity.phi = -dy * 0.004;
          this.updateCamera();
        }
      } else if (e.touches.length === 2) {
        const dist = getTouchDist(e.touches[0], e.touches[1]);
        const mid = getTouchMid(e.touches[0], e.touches[1]);

        if (this.touchState.prevDist > 0 && dist > 0) {
          const scaleRatio = this.touchState.prevDist / dist;
          this.zoomAtScreenPoint(mid.x, mid.y, scaleRatio);
        }
        if (this.touchState.prevMid) {
          this.panByScreenDelta(mid.x - this.touchState.prevMid.x, mid.y - this.touchState.prevMid.y);
        }

        this.touchState.prevDist = dist;
        this.touchState.prevMid = mid;
      }
    }, { passive: false });

    dom.addEventListener('touchend', (e) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        this.touchState.prevSingle = { x: t.clientX, y: t.clientY };
        this.touchState.prevDist = 0;
        this.touchState.prevMid = null;
      } else if (e.touches.length === 0) {
        if (!this.touchState.moved && this.touchState.startSingle) {
          const sx = this.touchState.startSingle.x;
          const sy = this.touchState.startSingle.y;
          this.mouseNDC.x = (sx / window.innerWidth) * 2 - 1;
          this.mouseNDC.y = -(sy / window.innerHeight) * 2 + 1;

          const now = Date.now();
          if (now - this.touchState.lastTapTime < 320) {
            const pt = this.getCursorBoardIntersection();
            if (pt) {
              this.goalTarget = new THREE.Vector3(
                Math.max(-10, Math.min(10, pt.x)),
                0,
                Math.max(-10, Math.min(10, pt.z))
              );
              this.goalSpherical = {
                radius: 10.5,
                theta: this.camSpherical.theta,
                phi: Math.min(this.camSpherical.phi, 0.55)
              };
              this.requestRender();
            }
          } else if (this.onTileHover) {
            this.raycaster.setFromCamera(this.mouseNDC, this.camera);
            const hits = this.raycaster.intersectObjects(this.tileMeshes);
            this.onTileHover(hits.length > 0 ? hits[0].object.userData.tileIndex : null);
          }
          this.touchState.lastTapTime = now;
        }

        this.touchState.prevSingle = null;
        this.touchState.startSingle = null;
        this.touchState.prevDist = 0;
        this.touchState.prevMid = null;
        if (this.panVelocity.lengthSq() > 0.02 || Math.abs(this.rotVelocity.theta) > 0.0002 || Math.abs(this.rotVelocity.phi) > 0.0002) {
          this.requestRender();
        }
      }
    });
  }

  animate() {
    this._rafId = null;
    if (this._isPageHidden) return;
    this._inAnimate = true;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - (this._lastAnimTs || nowMs)) / 1000));
    this._lastAnimTs = nowMs;
    const dt60 = dt * 60;
    const camAlpha = 1 - Math.exp(-8.5 * dt);
    let keepAnimating = false;

    if (!this.touchState?.prevSingle && !this.isDragging && !this.isPanning) {
      const velDecay = Math.pow(0.86, dt60);
      if (this.panVelocity.lengthSq() > 0.02) {
        this.panByScreenDelta(this.panVelocity.x * dt60, this.panVelocity.y * dt60);
        this.panVelocity.multiplyScalar(velDecay);
        keepAnimating = true;
      } else {
        this.panVelocity.set(0, 0);
      }
      if (Math.abs(this.rotVelocity.theta) > 0.0002 || Math.abs(this.rotVelocity.phi) > 0.0002) {
        this.camSpherical.theta += this.rotVelocity.theta * dt60;
        this.camSpherical.phi = Math.max(0.05, Math.min(1.38, this.camSpherical.phi + this.rotVelocity.phi * dt60));
        this.rotVelocity.theta *= velDecay;
        this.rotVelocity.phi *= velDecay;
        this.updateCamera();
        keepAnimating = true;
      }
    }

    if (this.followPawnId) {
      const fToken = this.tokenMeshes.get(this.followPawnId);
      if (fToken) {
        const desiredTarget = new THREE.Vector3(fToken.position.x, 0, fToken.position.z);
        const basePhi = this._savedFollowCam ? this._savedFollowCam.spherical.phi : this.camSpherical.phi;
        const desiredRadius = 14.5;
        const desiredPhi = Math.min(basePhi, 0.56);
        this.camTarget.lerp(desiredTarget, camAlpha);
        this.camSpherical.radius += (desiredRadius - this.camSpherical.radius) * camAlpha;
        this.camSpherical.phi += (desiredPhi - this.camSpherical.phi) * camAlpha;
        this.updateCamera();
        keepAnimating = true;
      }
    } else if (this.goalSpherical && this.goalTarget) {
      this.camSpherical.radius += (this.goalSpherical.radius - this.camSpherical.radius) * camAlpha;
      this.camSpherical.theta += (this.goalSpherical.theta - this.camSpherical.theta) * camAlpha;
      this.camSpherical.phi += (this.goalSpherical.phi - this.camSpherical.phi) * camAlpha;
      this.camTarget.lerp(this.goalTarget, camAlpha);
      this.updateCamera();

      if (
        Math.abs(this.goalSpherical.radius - this.camSpherical.radius) < 0.05 &&
        this.camTarget.distanceTo(this.goalTarget) < 0.03
      ) {
        this.camSpherical = { ...this.goalSpherical };
        this.camTarget.copy(this.goalTarget);
        this.updateCamera();
        this.goalSpherical = null;
        this.goalTarget = null;
      } else {
        keepAnimating = true;
      }
    }

    this.tokenMeshes.forEach((token) => {
      if (!token.userData.activeHop && Array.isArray(token.userData.stepQueue) && token.userData.stepQueue.length > 0) {
        const nextWp = token.userData.stepQueue.shift();
        token.userData.activeHop = {
          startPos: token.position.clone(),
          endPos: new THREE.Vector3(nextWp.x, 0.37, nextWp.z),
          t: 0
        };
        token.userData.targetPos = null;
      }

      if (token.userData.activeHop) {
        const hopObj = token.userData.activeHop;
        const queuedAhead = token.userData.stepQueue ? token.userData.stepQueue.length : 0;
        const hopsPerSec = queuedAhead >= 4 ? 6.8 : queuedAhead >= 1 ? 5.4 : 4.4;
        hopObj.t = Math.min(1, hopObj.t + dt * hopsPerSec);
        const s = hopObj.t * hopObj.t * (3 - 2 * hopObj.t);
        token.position.lerpVectors(hopObj.startPos, hopObj.endPos, s);
        const hopHeight = Math.sin(hopObj.t * Math.PI) * 0.44;
        token.position.y = 0.37 + hopHeight;
        if (token.userData.contactShadow) {
          token.userData.contactShadow.position.y = 0.002 - hopHeight;
          const sc = Math.max(0.65, 1 - hopHeight * 0.55);
          token.userData.contactShadow.scale.set(sc, sc, 1);
        }
        if (hopObj.t >= 1) {
          token.position.copy(hopObj.endPos);
          token.position.y = 0.37;
          token.userData.activeHop = null;
          if (token.userData.contactShadow) {
            token.userData.contactShadow.position.y = 0.002;
            token.userData.contactShadow.scale.set(1, 1, 1);
          }
          if (typeof window !== 'undefined' && window.net && !window.net.isHost && window.sfx?.step) {
            window.sfx.step();
          }
          if (Array.isArray(token.userData.stepQueue) && token.userData.stepQueue.length > 0) {
            keepAnimating = true;
          }
        } else {
          keepAnimating = true;
        }
      } else if (token.userData.targetPos) {
        const dist = token.position.distanceTo(token.userData.targetPos);
        if (dist > 0.015) {
          token.position.lerp(token.userData.targetPos, Math.min(1, 1 - Math.exp(-10 * dt)));
          token.position.y = 0.37;
          keepAnimating = true;
        } else {
          token.position.copy(token.userData.targetPos);
          token.position.y = 0.37;
          token.userData.targetPos = null;
        }
      } else {
        token.position.y = 0.37;
        if (token.userData.contactShadow) {
          token.userData.contactShadow.position.y = 0.002;
          token.userData.contactShadow.scale.set(1, 1, 1);
        }
      }
    });

    if (this.diceAnim) {
      if (this.diceAnim.mode === 'optimistic') {
        this.diceAnim.elapsed += dt;
        const bounce = Math.abs(Math.sin(this.diceAnim.elapsed * Math.PI * 3.8)) * 1.65;
        this.diceMeshes.forEach((die, i) => {
          const dir = i === 0 ? 1 : -1;
          die.rotation.x += 0.38 * dt60 * dir;
          die.rotation.y += 0.31 * dt60;
          die.rotation.z += 0.24 * dt60 * dir;
          die.position.y = 0.95 + bounce;
        });
        if (this.diceAnim.elapsed >= this.diceAnim.maxDuration) {
          this.cancelOptimisticDiceRoll();
        } else {
          keepAnimating = true;
        }
      } else {
        this.diceAnim.progress += dt * (this.diceAnim.speed || 2.7);
        const t = Math.min(1, this.diceAnim.progress);
        this.diceMeshes.forEach((die, i) => {
          const tgt = this.diceAnim.targets[i];
          if (t < 1) {
            die.rotation.x += 0.35 * dt60;
            die.rotation.y += 0.28 * dt60;
            die.rotation.z += 0.22 * dt60;
            die.position.y = 0.85 + Math.abs(Math.sin(t * Math.PI * 3)) * 2.1 * (1 - t);
          } else {
            die.rotation.set(tgt.x, 0, tgt.z);
            die.position.y = 0.85;
          }
        });
        if (t >= 1) this.diceAnim = null;
        else keepAnimating = true;
      }
    }

    // 3D Chance / Community Chest Card Draw & Flip Animation
    if (this.cardAnim) {
      const ca = this.cardAnim;
      if (ca.progress < 1) {
        ca.progress = Math.min(1, ca.progress + dt * 1.9);
        const ease = 1 - Math.pow(1 - ca.progress, 3);
        ca.mesh.position.lerpVectors(ca.startPos, ca.endPos, ease);
        ca.mesh.position.y += Math.sin(ease * Math.PI) * 2.2;
        ca.mesh.rotation.x = Math.PI * (1 - ease) + 0.38 * ease;
        ca.mesh.rotation.y = (-Math.PI / 4) * (1 - ease);
        keepAnimating = true;
      } else {
        ca.holdTimer += dt60;
        ca.mesh.position.y = ca.endPos.y + Math.sin(ca.holdTimer * 0.06) * 0.08;
        if (ca.holdTimer > 165) {
          this.disposeCardAnimMesh(ca.mesh);
          this.cardAnim = null;
        } else {
          keepAnimating = true;
        }
      }
    }

    if (this._hoverDirty && this.onTileHover && !this.isDragging) {
      this._hoverDirty = false;
      this.raycaster.setFromCamera(this.mouseNDC, this.camera);
      const hits = this.raycaster.intersectObjects(this.tileMeshes);
      const hitTile = hits.length > 0 ? hits[0].object.userData.tileIndex : null;
      if (hitTile !== this._lastHoverTile) {
        this._lastHoverTile = hitTile;
        this.onTileHover(hitTile);
      }
    }

    if (this._landingGlow) {
      this._landingGlow.age += dt60;
      const pulse = 0.25 + Math.abs(Math.sin(this._landingGlow.age * 0.09)) * 0.45;
      this._landingGlow.mat.opacity = this._landingGlow.age > 120
        ? Math.max(0, this._landingGlow.mat.opacity - 0.03 * dt60)
        : pulse;
      if (this._landingGlow.age > 150) {
        this.scene.remove(this._landingGlow.mesh);
        this._landingGlow.geo.dispose();
        this._landingGlow.mat.dispose();
        this._landingGlow = null;
      } else {
        keepAnimating = true;
      }
    }

    if (Array.isArray(this.floatingPopups) && this.floatingPopups.length > 0) {
      for (let i = this.floatingPopups.length - 1; i >= 0; i--) {
        const fp = this.floatingPopups[i];
        fp.age += dt60;
        fp.sprite.position.y += 0.022 * dt60;
        if (fp.age > 55) {
          fp.mat.opacity = Math.max(0, 1 - (fp.age - 55) / 35);
        }
        if (fp.age >= 90) {
          this.scene.remove(fp.sprite);
          fp.tex.dispose();
          fp.mat.dispose();
          this.floatingPopups.splice(i, 1);
        }
      }
      if (this.floatingPopups.length > 0) {
        keepAnimating = true;
      }
    }

    this._needsRender = false;
    this._inAnimate = false;
    this.renderer.render(this.scene, this.camera);

    if (keepAnimating && !this._isPageHidden && this._rafId === null) {
      this._rafId = requestAnimationFrame(() => this.animate());
    }
  }
}

window.BoardRenderer3D = BoardRenderer3D;
