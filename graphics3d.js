// Exact gidd.io 3D Isometric Board Renderer
// Features: 40-tile 11x11 perimeter, character watermark in center pit,
// glowing colored rent/price bars on inner edges, 3D houses & skyscrapers,
// blue 3D dice, cursor-targeted zoom anywhere, and full-board Reset Camera.
class BoardRenderer3D {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 250);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camSpherical = { radius: 31, theta: Math.PI * 0.25, phi: 0.76 };
    this.camTarget = new THREE.Vector3(-0.6, 0, 0);
    this.goalSpherical = null;
    this.goalTarget = null;

    this.isDragging = false;
    this.isPanning = false;
    this.prevMouse = { x: 0, y: 0 };
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.35);
    this.touchOneFingerMode = 'pan'; // 'pan' or 'rotate'
    this.panVelocity = new THREE.Vector2(0, 0);
    this.rotVelocity = { theta: 0, phi: 0 };

    this.tileMeshes = [];
    this.tileCoords = [];
    this.ownerStrips = [];
    this.buildingGroups = [];
    this.tokenMeshes = new Map();
    this.diceMeshes = [];
    this.diceAnim = null;

    this.raycaster = new THREE.Raycaster();
    this.mouseNDC = new THREE.Vector2(-99, -99);
    this.onTileHover = null;

    this.initLights();
    this.buildBoard();
    this.buildDice();
    this.bindControls();
    this.resetCamera(false, false);
    this.animate();
  }

  initLights() {
    const ambient = new THREE.AmbientLight(0xe2e8f0, 0.86);
    this.scene.add(ambient);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
    dirLight.position.set(12, 28, 14);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    const d = 16;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    this.scene.add(dirLight);
  }

  getGridPosition(index) {
    // 11x11 perimeter: 40 tiles (10 steps per side)
    const step = 1.54;
    const half = 5 * step;
    if (index < 10) {
      return { x: -half + index * step, z: -half, side: 0 };
    } else if (index < 20) {
      const k = index - 10;
      return { x: half, z: -half + k * step, side: 1 };
    } else if (index < 30) {
      const k = index - 20;
      return { x: half - k * step, z: half, side: 2 };
    } else {
      const k = index - 30;
      return { x: -half, z: half - k * step, side: 3 };
    }
  }

  createCenterWatermark() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#181c26';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle gidd.io bespectacled character silhouette in center pit
    ctx.save();
    ctx.translate(256, 265);
    ctx.rotate(-Math.PI * 0.25);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 10;

    // Head & Hair
    ctx.beginPath();
    ctx.arc(0, -25, 86, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glasses
    ctx.strokeRect(-65, -45, 52, 36);
    ctx.strokeRect(13, -45, 52, 36);
    ctx.beginPath();
    ctx.moveTo(-13, -28);
    ctx.lineTo(13, -28);
    ctx.stroke();

    // Suit shoulders & tie
    ctx.beginPath();
    ctx.ellipse(0, 120, 120, 68, 0, Math.PI, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  createTileTexture(tile, ownerColor = null, currentRentOrPrice = null) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1b202c';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 504);

    // Flag / Icon
    ctx.font = '104px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tile.flag || '🏙️', 256, 126);

    // High-contrast crisp city/tile name
    ctx.fillStyle = '#ffffff';
    const words = tile.name.split(' ');
    if (tile.name.length > 10 && words.length > 1) {
      ctx.font = '800 50px Inter, system-ui, sans-serif';
      const mid = Math.ceil(words.length / 2);
      ctx.fillText(words.slice(0, mid).join(' '), 256, 246, 470);
      ctx.fillText(words.slice(mid).join(' '), 256, 304, 470);
    } else {
      const fSize = tile.name.length > 8 ? 54 : 64;
      ctx.font = `800 ${fSize}px Inter, system-ui, sans-serif`;
      ctx.fillText(tile.name, 256, 274, 470);
    }

    // Bottom colored ownership/price bar (matches gidd.io glowing green/yellow/red edge bars)
    const barColor = ownerColor || (tile.price ? '#283042' : 'transparent');
    if (barColor !== 'transparent') {
      ctx.fillStyle = barColor;
      ctx.fillRect(14, 396, 484, 96);
    }

    const bottomVal =
      currentRentOrPrice !== null
        ? `$${currentRentOrPrice}`
        : tile.price
        ? `$${tile.price}`
        : tile.sub || '';

    if (bottomVal) {
      ctx.fillStyle = ownerColor ? '#0f172a' : '#cbd5e1';
      ctx.font = '800 54px Inter, system-ui, sans-serif';
      ctx.fillText(bottomVal, 256, 446, 460);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  buildBoard() {
    const centerGeo = new THREE.BoxGeometry(17.2, 0.45, 17.2);
    const centerMat = new THREE.MeshStandardMaterial({ color: 0x181c26, roughness: 0.75 });
    const centerBase = new THREE.Mesh(centerGeo, centerMat);
    centerBase.position.y = -0.15;
    centerBase.receiveShadow = true;
    this.scene.add(centerBase);

    const emblemPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(13.8, 13.8),
      new THREE.MeshBasicMaterial({ map: this.createCenterWatermark() })
    );
    emblemPlane.rotation.x = -Math.PI / 2;
    emblemPlane.position.y = 0.08;
    this.scene.add(emblemPlane);

    window.BOARD_TILES.forEach((tile, idx) => {
      const pos = this.getGridPosition(idx);
      this.tileCoords.push(pos);

      const isCorner = idx % 10 === 0;
      const size = isCorner ? 1.76 : 1.48;
      const geo = new THREE.BoxGeometry(size, 0.55, size);
      const topTex = this.createTileTexture(tile);
      const sideMat = new THREE.MeshStandardMaterial({ color: 0x1c212e, roughness: 0.6 });
      const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.4 });

      const mesh = new THREE.Mesh(geo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      mesh.position.set(pos.x, 0.1, pos.z);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.userData = { tileIndex: idx, topMat };

      // Orient all 40 tiles in one single uniform direction facing the viewer's camera
      // so every property name, flag, and price bar reads upright without tilting your head
      const uniformRot = Math.PI * 0.25;
      mesh.rotation.y = uniformRot;

      this.scene.add(mesh);
      this.tileMeshes.push(mesh);

      const bGroup = new THREE.Group();
      bGroup.position.set(pos.x, 0.38, pos.z);
      bGroup.rotation.y = uniformRot;
      this.scene.add(bGroup);
      this.buildingGroups.push(bGroup);
    });
  }

  updatePropertyVisuals(propertiesState, players, getRentFn) {
    window.BOARD_TILES.forEach((tile, idx) => {
      const state = propertiesState[idx];
      const mesh = this.tileMeshes[idx];
      const bGroup = this.buildingGroups[idx];

      while (bGroup.children.length > 0) bGroup.remove(bGroup.children[0]);

      let ownerColor = null;
      let displayAmt = null;
      if (state && state.ownerId) {
        const owner = players.find((p) => p.id === state.ownerId);
        if (owner) {
          ownerColor = state.mortgaged ? '#475569' : owner.color;
          displayAmt = getRentFn ? getRentFn(tile, state) : tile.price;
        }
      }

      if (mesh && mesh.userData.topMat) {
        const key = `${ownerColor || 'none'}-${displayAmt || 'base'}`;
        if (mesh.userData.lastTexKey !== key) {
          mesh.userData.lastTexKey = key;
          mesh.userData.topMat.map = this.createTileTexture(tile, ownerColor, displayAmt);
          mesh.userData.topMat.needsUpdate = true;
        }
      }

      if (!state || !state.ownerId) return;

      if (state.houses > 0 && state.houses < 5) {
        const houseMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.35 });
        const roofMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4 });
        for (let h = 0; h < state.houses; h++) {
          const offset = (h - (state.houses - 1) / 2) * 0.28;
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.22), houseMat);
          body.position.set(offset, 0.1, -0.5);
          body.castShadow = true;
          const roof = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.15, 4), roofMat);
          roof.position.set(offset, 0.27, -0.5);
          roof.rotation.y = Math.PI * 0.25;
          bGroup.add(body, roof);
        }
      } else if (state.houses === 5) {
        const towerMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.3, roughness: 0.25 });
        const crownMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.88, 0.38), towerMat);
        tower.position.set(0, 0.44, -0.5);
        tower.castShadow = true;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.28), crownMat);
        crown.position.set(0, 0.96, -0.5);
        bGroup.add(tower, crown);
      }
    });
  }

  syncTokens(players) {
    this.tokenMeshes.forEach((mesh, id) => {
      if (!players.some((p) => p.id === id)) {
        this.scene.remove(mesh);
        this.tokenMeshes.delete(id);
      }
    });

    players.forEach((p, idx) => {
      let token = this.tokenMeshes.get(p.id);
      if (!token) {
        token = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: p.color, metalness: 0.25, roughness: 0.25 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.16, 20), mat);
        base.position.y = 0.08;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.38, 20), mat);
        stem.position.y = 0.33;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 20), mat);
        head.position.y = 0.58;
        base.castShadow = stem.castShadow = head.castShadow = true;
        token.add(base, stem, head);
        this.scene.add(token);
        this.tokenMeshes.set(p.id, token);
      }

      token.visible = !p.bankrupt;
      const coord = this.tileCoords[p.pos] || { x: 0, z: 0 };
      const angle = (idx / Math.max(players.length, 1)) * Math.PI * 2;
      const spread = 0.28;
      const targetX = coord.x + Math.cos(angle) * spread;
      const targetZ = coord.z + Math.sin(angle) * spread;

      if (!token.userData.initialized) {
        token.position.set(targetX, 0.38, targetZ);
        token.userData.initialized = true;
      } else {
        token.userData.targetPos = new THREE.Vector3(targetX, 0.38, targetZ);
      }
    });
  }

  createDieFaceTexture(num) {
    // Deep blue/slate 3D dice matching gidd.io screenshot
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#364166';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#252d4a';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 120, 120);

    ctx.fillStyle = '#e2e8f0';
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
    return new THREE.CanvasTexture(c);
  }

  buildDice() {
    const faceOrder = [3, 4, 1, 6, 2, 5];
    const mats = faceOrder.map(
      (n) => new THREE.MeshStandardMaterial({ map: this.createDieFaceTexture(n), roughness: 0.3 })
    );
    const geo = new THREE.BoxGeometry(0.95, 0.95, 0.95);

    for (let i = 0; i < 2; i++) {
      const die = new THREE.Mesh(geo, mats);
      die.position.set(i === 0 ? -1.4 : 0.4, 0.56, -0.4);
      die.castShadow = true;
      this.scene.add(die);
      this.diceMeshes.push(die);
    }
  }

  rollDiceVisual(d1, d2) {
    const faceRotations = {
      1: { x: 0, z: 0 },
      6: { x: Math.PI, z: 0 },
      2: { x: -Math.PI / 2, z: 0 },
      5: { x: Math.PI / 2, z: 0 },
      3: { x: 0, z: Math.PI / 2 },
      4: { x: 0, z: -Math.PI / 2 }
    };
    this.diceAnim = { progress: 0, targets: [faceRotations[d1], faceRotations[d2]] };
  }

  updateCamera() {
    const { radius, theta, phi } = this.camSpherical;
    this.camera.position.x = this.camTarget.x + radius * Math.sin(phi) * Math.cos(theta);
    this.camera.position.y = this.camTarget.y + radius * Math.cos(phi);
    this.camera.position.z = this.camTarget.z + radius * Math.sin(phi) * Math.sin(theta);
    this.camera.lookAt(this.camTarget);
  }

  computeFullBoardRadius() {
    const boardSpan = 18.6;
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const minFov = Math.min(vFov, hFov);
    return Math.max(25, Math.min(44, (boardSpan * 0.62) / Math.tan(minFov / 2)));
  }

  resetCamera(topDown = false, smooth = true) {
    const targetPhi = topDown ? 0.06 : 0.75;
    const targetRadius = this.computeFullBoardRadius();
    const nextSpherical = { radius: targetRadius, theta: Math.PI * 0.25, phi: targetPhi };
    // Shift slightly so board sits cleanly to the left of the right-hand HUD cards (matching gidd.io)
    const nextTarget = new THREE.Vector3(1.1, 0, -1.1);

    if (smooth) {
      this.goalSpherical = nextSpherical;
      this.goalTarget = nextTarget;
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
    this.goalSpherical = null;
    this.goalTarget = null;

    this.mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
    this.mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;
    const beforeHit = this.getCursorBoardIntersection();

    this.camSpherical.radius = Math.max(6.5, Math.min(46, this.camSpherical.radius * scaleRatio));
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
    dom.style.touchAction = 'none';
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    // Mouse Controls
    dom.addEventListener('mousedown', (e) => {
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
        this.goalSpherical = { radius: 10.5, theta: this.camSpherical.theta, phi: Math.min(this.camSpherical.phi, 0.72) };
      }
    });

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
        this.camSpherical.phi = Math.max(0.06, Math.min(1.38, this.camSpherical.phi - dy * 0.007));
        this.updateCamera();
      } else if (this.isPanning) {
        this.panByScreenDelta(dx, dy);
      }
    });

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
      this.zoomAtScreenPoint(e.clientX, e.clientY, zoomFactor);
    }, { passive: false });

    // Touchscreen-First Gestures:
    // - 1-finger drag pans (default) or orbits (toggleable) with smooth glide inertia
    // - 2-finger pinch zooms smoothly toward midpoint + 2-finger drag pans/orbits
    // - Single-tap inspects property deed; double-tap zooms straight onto tapped property
    this.touchState = {
      prevDist: 0,
      prevMid: null,
      prevSingle: null,
      startSingle: null,
      moved: false,
      lastTapTime: 0
    };

    const getTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    const getTouchMid = (t1, t2) => ({ x: (t1.clientX + t2.clientX) * 0.5, y: (t1.clientY + t2.clientY) * 0.5 });

    dom.addEventListener('touchstart', (e) => {
      e.preventDefault();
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
          this.camSpherical.phi = Math.max(0.06, Math.min(1.38, this.camSpherical.phi - dy * 0.008));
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
        // Handle clean tap (inspect deed) and double-tap (zoom onto tile)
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
                phi: Math.min(this.camSpherical.phi, 0.72)
              };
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
      }
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  animate() {
    requestAnimationFrame(() => this.animate());

    // Smooth touch glide momentum after lifting finger
    if (!this.touchState?.prevSingle && !this.isDragging && !this.isPanning) {
      if (this.panVelocity.lengthSq() > 0.02) {
        this.panByScreenDelta(this.panVelocity.x, this.panVelocity.y);
        this.panVelocity.multiplyScalar(0.86);
      } else {
        this.panVelocity.set(0, 0);
      }
      if (Math.abs(this.rotVelocity.theta) > 0.0002 || Math.abs(this.rotVelocity.phi) > 0.0002) {
        this.camSpherical.theta += this.rotVelocity.theta;
        this.camSpherical.phi = Math.max(0.06, Math.min(1.38, this.camSpherical.phi + this.rotVelocity.phi));
        this.rotVelocity.theta *= 0.86;
        this.rotVelocity.phi *= 0.86;
        this.updateCamera();
      }
    }

    if (this.goalSpherical && this.goalTarget) {
      this.camSpherical.radius += (this.goalSpherical.radius - this.camSpherical.radius) * 0.14;
      this.camSpherical.theta += (this.goalSpherical.theta - this.camSpherical.theta) * 0.14;
      this.camSpherical.phi += (this.goalSpherical.phi - this.camSpherical.phi) * 0.14;
      this.camTarget.lerp(this.goalTarget, 0.14);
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
      }
    }

    this.tokenMeshes.forEach((token) => {
      if (token.userData.targetPos) {
        const dist = token.position.distanceTo(token.userData.targetPos);
        if (dist > 0.015) {
          token.position.lerp(token.userData.targetPos, 0.18);
          token.position.y = 0.38 + Math.sin(Math.min(dist, 1.5) * Math.PI) * 0.45;
        } else {
          token.position.copy(token.userData.targetPos);
          token.userData.targetPos = null;
        }
      }
    });

    if (this.diceAnim) {
      this.diceAnim.progress += 0.04;
      const t = Math.min(1, this.diceAnim.progress);
      this.diceMeshes.forEach((die, i) => {
        const tgt = this.diceAnim.targets[i];
        if (t < 1) {
          die.rotation.x += 0.35;
          die.rotation.y += 0.28;
          die.rotation.z += 0.22;
          die.position.y = 0.56 + Math.abs(Math.sin(t * Math.PI * 3)) * 2.1 * (1 - t);
        } else {
          die.rotation.set(tgt.x, 0, tgt.z);
          die.position.y = 0.56;
        }
      });
      if (t >= 1) this.diceAnim = null;
    }

    if (this.onTileHover && !this.isDragging) {
      this.raycaster.setFromCamera(this.mouseNDC, this.camera);
      const hits = this.raycaster.intersectObjects(this.tileMeshes);
      this.onTileHover(hits.length > 0 ? hits[0].object.userData.tileIndex : null);
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.BoardRenderer3D = BoardRenderer3D;
