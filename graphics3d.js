// Three.js Isometric 3D Graphics Engine for gidd.poly
// Enhanced with ultra-crisp 512px tile typography, full-board reset framing,
// cursor-targeted zoom anywhere on the board, and double-click focus.
class BoardRenderer3D {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 250);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // Camera orbit & target parameters (framed so the entire 10x10 board fits cleanly in Reset View)
    this.camSpherical = { radius: 29.5, theta: Math.PI * 0.25, phi: 0.76 };
    this.camTarget = new THREE.Vector3(0, 0, 0);
    this.goalSpherical = null;
    this.goalTarget = null;

    this.isDragging = false;
    this.isPanning = false;
    this.prevMouse = { x: 0, y: 0 };

    // Board ground plane for cursor-centric zooming & panning anywhere
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.35);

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
    const ambient = new THREE.AmbientLight(0xe2e8f0, 0.82);
    this.scene.add(ambient);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.92);
    dirLight.position.set(12, 26, 14);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 65;
    const d = 15;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    this.scene.add(dirLight);

    const rimLight = new THREE.PointLight(0x38bdf8, 0.55, 50);
    rimLight.position.set(-14, 12, -14);
    this.scene.add(rimLight);
  }

  getGridPosition(index) {
    // 10x10 perimeter: 36 tiles (9 steps per side)
    const step = 1.68;
    const half = 4.5 * step;
    if (index < 9) {
      return { x: -half + index * step, z: -half, side: 0 };
    } else if (index < 18) {
      const k = index - 9;
      return { x: half, z: -half + k * step, side: 1 };
    } else if (index < 27) {
      const k = index - 18;
      return { x: half - k * step, z: half, side: 2 };
    } else {
      const k = index - 27;
      return { x: -half, z: half - k * step, side: 3 };
    }
  }

  createTileTexture(tile) {
    // 512x512 high-resolution texture so property names & prices remain razor-sharp
    // both in full-board reset view and at extreme close-up zoom
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // High-contrast slate card background
    ctx.fillStyle = '#191f2c';
    ctx.fillRect(0, 0, 512, 512);

    // Crisp outer border
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 502);

    // Vibrant top color banner
    ctx.fillStyle = tile.color || '#334155';
    ctx.fillRect(10, 10, 492, 68);

    // Flag / Icon centered in upper-middle
    ctx.font = '96px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tile.flag || '🏙️', 256, 168);

    // High-legibility Property / City Name (auto-fit & multi-line if long)
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;

    const words = tile.name.split(' ');
    if (tile.name.length > 11 && words.length > 1) {
      ctx.font = '800 48px Inter, system-ui, sans-serif';
      const mid = Math.ceil(words.length / 2);
      const line1 = words.slice(0, mid).join(' ');
      const line2 = words.slice(mid).join(' ');
      ctx.fillText(line1, 256, 278, 468);
      ctx.fillText(line2, 256, 334, 468);
    } else {
      const fontSize = tile.name.length > 9 ? 52 : 62;
      ctx.font = `800 ${fontSize}px Inter, system-ui, sans-serif`;
      ctx.fillText(tile.name, 256, 304, 468);
    }

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Bright readable price tag or action subtitle at bottom
    const bottomTxt = tile.price ? `$${tile.price}` : (tile.sub || '');
    if (bottomTxt) {
      ctx.fillStyle = tile.price ? '#38bdf8' : '#cbd5e1';
      ctx.font = '800 48px Inter, system-ui, sans-serif';
      ctx.fillText(bottomTxt, 256, 434, 468);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  buildBoard() {
    // Center dark pit
    const centerGeo = new THREE.BoxGeometry(16.9, 0.45, 16.9);
    const centerMat = new THREE.MeshStandardMaterial({
      color: 0x141822,
      roughness: 0.72,
      metalness: 0.12
    });
    const centerBase = new THREE.Mesh(centerGeo, centerMat);
    centerBase.position.y = -0.15;
    centerBase.receiveShadow = true;
    this.scene.add(centerBase);

    // Subtle center watermark emblem
    const logoCanvas = document.createElement('canvas');
    logoCanvas.width = 512;
    logoCanvas.height = 512;
    const lctx = logoCanvas.getContext('2d');
    lctx.fillStyle = '#141822';
    lctx.fillRect(0, 0, 512, 512);
    lctx.fillStyle = 'rgba(255,255,255,0.04)';
    lctx.font = 'bold 64px Fredoka, sans-serif';
    lctx.textAlign = 'center';
    lctx.fillText('gidd.poly', 256, 250);
    lctx.font = 'bold 24px Inter, sans-serif';
    lctx.fillText('3D WORLD EDITION', 256, 295);
    const logoTex = new THREE.CanvasTexture(logoCanvas);
    const emblemPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(12.5, 12.5),
      new THREE.MeshBasicMaterial({ map: logoTex })
    );
    emblemPlane.rotation.x = -Math.PI / 2;
    emblemPlane.position.y = 0.08;
    this.scene.add(emblemPlane);

    // 36 Tiles around perimeter
    window.BOARD_TILES.forEach((tile, idx) => {
      const pos = this.getGridPosition(idx);
      this.tileCoords.push(pos);

      const isCorner = idx % 9 === 0;
      const size = isCorner ? 1.88 : 1.60;
      const geo = new THREE.BoxGeometry(size, 0.55, size);
      const topTex = this.createTileTexture(tile);
      const sideMat = new THREE.MeshStandardMaterial({ color: 0x1e2433, roughness: 0.6 });
      const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.4 });

      const mesh = new THREE.Mesh(geo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      mesh.position.set(pos.x, 0.1, pos.z);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.userData = { tileIndex: idx };

      // Orient every tile so its text faces upright toward the viewer from the perimeter
      const rotMap = [Math.PI, Math.PI * 0.5, 0, -Math.PI * 0.5];
      mesh.rotation.y = rotMap[pos.side];

      this.scene.add(mesh);
      this.tileMeshes.push(mesh);

      // Glowing ownership bar on inner edge
      const stripGeo = new THREE.BoxGeometry(size * 0.88, 0.14, 0.18);
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x000000,
        roughness: 0.3
      });
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(pos.x, 0.39, pos.z);
      strip.rotation.y = rotMap[pos.side];
      strip.translateZ(size * 0.44);
      strip.visible = false;
      this.scene.add(strip);
      this.ownerStrips.push(strip);

      // Container for 3D houses & hotels
      const bGroup = new THREE.Group();
      bGroup.position.set(pos.x, 0.38, pos.z);
      bGroup.rotation.y = rotMap[pos.side];
      this.scene.add(bGroup);
      this.buildingGroups.push(bGroup);
    });
  }

  updatePropertyVisuals(propertiesState, players) {
    window.BOARD_TILES.forEach((tile, idx) => {
      const state = propertiesState[idx];
      const strip = this.ownerStrips[idx];
      const bGroup = this.buildingGroups[idx];

      while (bGroup.children.length > 0) {
        bGroup.remove(bGroup.children[0]);
      }

      if (!state || state.ownerId === null) {
        strip.visible = false;
        return;
      }

      const owner = players.find((p) => p.id === state.ownerId);
      if (owner) {
        strip.visible = true;
        strip.material.color.set(owner.color);
        strip.material.emissive.set(owner.color);
        strip.material.emissiveIntensity = state.mortgaged ? 0.05 : 0.45;
      }

      if (state.houses > 0 && state.houses < 5) {
        const houseMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.35 });
        const roofMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4 });
        for (let h = 0; h < state.houses; h++) {
          const offset = (h - (state.houses - 1) / 2) * 0.32;
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), houseMat);
          body.position.set(offset, 0.11, -0.54);
          body.castShadow = true;
          const roof = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.16, 4), roofMat);
          roof.position.set(offset, 0.29, -0.54);
          roof.rotation.y = Math.PI * 0.25;
          bGroup.add(body, roof);
        }
      } else if (state.houses === 5) {
        const towerMat = new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          metalness: 0.35,
          roughness: 0.25
        });
        const accentMat = new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0x991b1b,
          emissiveIntensity: 0.35
        });
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.95, 0.42), towerMat);
        tower.position.set(0, 0.475, -0.54);
        tower.castShadow = true;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.32), accentMat);
        crown.position.set(0, 1.04, -0.54);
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
        const mat = new THREE.MeshStandardMaterial({
          color: p.color,
          metalness: 0.3,
          roughness: 0.25
        });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.18, 20), mat);
        base.position.y = 0.09;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.18, 0.40, 20), mat);
        stem.position.y = 0.35;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 20), mat);
        head.position.y = 0.62;

        base.castShadow = true;
        stem.castShadow = true;
        head.castShadow = true;
        token.add(base, stem, head);
        this.scene.add(token);
        this.tokenMeshes.set(p.id, token);
      }

      token.visible = !p.bankrupt;
      const coord = this.tileCoords[p.pos] || { x: 0, z: 0 };
      const angle = (idx / Math.max(players.length, 1)) * Math.PI * 2;
      const spread = 0.32;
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
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 120, 120);

    ctx.fillStyle = '#f8fafc';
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
      (n) => new THREE.MeshStandardMaterial({ map: this.createDieFaceTexture(n), roughness: 0.25 })
    );
    const geo = new THREE.BoxGeometry(0.95, 0.95, 0.95);

    for (let i = 0; i < 2; i++) {
      const die = new THREE.Mesh(geo, mats);
      die.position.set(i === 0 ? -1.1 : 1.1, 0.6, 0);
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
    this.diceAnim = {
      progress: 0,
      targets: [faceRotations[d1], faceRotations[d2]]
    };
  }

  updateCamera() {
    const { radius, theta, phi } = this.camSpherical;
    this.camera.position.x = this.camTarget.x + radius * Math.sin(phi) * Math.cos(theta);
    this.camera.position.y = this.camTarget.y + radius * Math.cos(phi);
    this.camera.position.z = this.camTarget.z + radius * Math.sin(phi) * Math.sin(theta);
    this.camera.lookAt(this.camTarget);
  }

  // Automatically computes the exact distance needed so the entire 10x10 board
  // fits comfortably inside any screen aspect ratio with readable property names
  computeFullBoardRadius(phi) {
    const boardSpan = 18.2; // Outer edge-to-edge diameter including corners
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const minFov = Math.min(vFov, hFov);
    const dist = (boardSpan * 0.62) / Math.tan(minFov / 2);
    return Math.max(24, Math.min(44, dist));
  }

  resetCamera(topDown = false, smooth = true) {
    const targetPhi = topDown ? 0.06 : 0.74;
    const targetRadius = this.computeFullBoardRadius(targetPhi);
    const nextSpherical = { radius: targetRadius, theta: Math.PI * 0.25, phi: targetPhi };
    const nextTarget = new THREE.Vector3(0, 0, 0);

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

  focusPoint(worldPoint, zoomRadius = 11.5) {
    this.goalTarget = new THREE.Vector3(
      Math.max(-10, Math.min(10, worldPoint.x)),
      0,
      Math.max(-10, Math.min(10, worldPoint.z))
    );
    this.goalSpherical = {
      radius: zoomRadius,
      theta: this.camSpherical.theta,
      phi: Math.min(this.camSpherical.phi, 0.72)
    };
  }

  getCursorBoardIntersection() {
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);
    const hitPoint = new THREE.Vector3();
    const intersected = this.raycaster.ray.intersectPlane(this.boardPlane, hitPoint);
    return intersected ? hitPoint : null;
  }

  bindControls() {
    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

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

    // Double-click anywhere on the board or a tile to smoothly zoom right onto that spot
    dom.addEventListener('dblclick', (e) => {
      this.mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
      const pt = this.getCursorBoardIntersection();
      if (pt) {
        this.focusPoint(pt, 10.5);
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
        // Camera-relative panning across any part of the board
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
    });

    // Cursor-centric scroll wheel zoom: zooms directly toward wherever the player's cursor is pointing!
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.goalSpherical = null;
      this.goalTarget = null;

      const beforeHit = this.getCursorBoardIntersection();
      const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
      this.camSpherical.radius = Math.max(6.5, Math.min(46, this.camSpherical.radius * zoomFactor));
      this.updateCamera();

      if (beforeHit && e.deltaY < 0) {
        const afterHit = this.getCursorBoardIntersection();
        if (afterHit) {
          const shift = beforeHit.clone().sub(afterHit);
          this.camTarget.add(shift);
          this.camTarget.x = Math.max(-11, Math.min(11, this.camTarget.x));
          this.camTarget.z = Math.max(-11, Math.min(11, this.camTarget.z));
          this.updateCamera();
        }
      }
    }, { passive: false });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  animate() {
    requestAnimationFrame(() => this.animate());

    // Smooth camera transition for Reset View & Double-Click Focus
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

    // Smooth parabolic token movement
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

    // 3D Dice tumble animation
    if (this.diceAnim) {
      this.diceAnim.progress += 0.04;
      const t = Math.min(1, this.diceAnim.progress);
      this.diceMeshes.forEach((die, i) => {
        const tgt = this.diceAnim.targets[i];
        if (t < 1) {
          die.rotation.x += 0.35;
          die.rotation.y += 0.28;
          die.rotation.z += 0.22;
          die.position.y = 0.6 + Math.abs(Math.sin(t * Math.PI * 3)) * 2.2 * (1 - t);
        } else {
          die.rotation.set(tgt.x, 0, tgt.z);
          die.position.y = 0.6;
        }
      });
      if (t >= 1) this.diceAnim = null;
    }

    // Raycast tile hover inspection
    if (this.onTileHover && !this.isDragging) {
      this.raycaster.setFromCamera(this.mouseNDC, this.camera);
      const hits = this.raycaster.intersectObjects(this.tileMeshes);
      if (hits.length > 0) {
        this.onTileHover(hits[0].object.userData.tileIndex);
      } else {
        this.onTileHover(null);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.BoardRenderer3D = BoardRenderer3D;
