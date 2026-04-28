import { useState, useEffect, useRef, useCallback } from "react";

// ============================================================
// 🧊 Temperature Puzzle — 凍結・溶解を使って進むパズルアクション
// ============================================================

const TILE = 32;
const COLS = 25;
const ROWS = 16;
const W = COLS * TILE;
const H = ROWS * TILE;
const GRAVITY = 0.35;
const JUMP = -8;
const SPEED = 3;

// 0=empty, 1=wall, 2=water, 3=lava, 4=ice(frozen water), 5=obsidian(cooled lava), 6=goal, 7=orb, 8=steam, 9=spawn
type TileType = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number; }

interface Level {
  map: TileType[][];
  spawn: { x: number; y: number };
  hint: string;
}

function parseLevelStr(rows: string[]): Level {
  const map: TileType[][] = [];
  let spawn = { x: 2, y: 12 };
  for (let r = 0; r < ROWS; r++) {
    const row: TileType[] = [];
    const line = rows[r] || "";
    for (let c = 0; c < COLS; c++) {
      const ch = line[c] || " ";
      let t: TileType = 0;
      if (ch === "#") t = 1;
      else if (ch === "W") t = 2;
      else if (ch === "L") t = 3;
      else if (ch === "I") t = 4;
      else if (ch === "O") t = 5;
      else if (ch === "G") t = 6;
      else if (ch === "o") t = 7;
      else if (ch === "P") { t = 0; spawn = { x: c, y: r }; }
      row.push(t);
    }
    map.push(row);
  }
  return { map, spawn, hint: "" };
}

function makeLevels(): Level[] {
  const levels = [
    { rows: [
      "#########################",
      "#                       #",
      "#                       #",
      "#  P                    #",
      "#  ##                   #",
      "#       o               #",
      "#      ###    o         #",
      "#                ###    #",
      "#  WWWWWW              G#",
      "#  WWWWWW          #####",
      "#  WWWWWW               #",
      "########    ###         #",
      "#                       #",
      "#       ###             #",
      "#                       #",
      "#########################",
    ], hint: "Freeze water (E) to make ice bridges! Thaw (Q) to melt ice. Reach the green goal." },
    { rows: [
      "#########################",
      "#        o              #",
      "#       ###             #",
      "#  P                    #",
      "#  ##                   #",
      "#                       #",
      "#     LLLLLL            #",
      "#     LLLLLL    o       #",
      "#     LLLLLL   ###      #",
      "######LLLLLL            #",
      "#     LLLLLL        o  G#",
      "#     LLLLLL       #####",
      "#                       #",
      "#         ###           #",
      "#                       #",
      "#########################",
    ], hint: "Cool lava to create obsidian platforms! Be careful — lava kills!" },
    { rows: [
      "#########################",
      "#   o        o       o  #",
      "#  ###      ###     ### #",
      "#P                      #",
      "###                     #",
      "#                       #",
      "#  WWWW  LLLL  WWWW     #",
      "#  WWWW  LLLL  WWWW    G#",
      "#  WWWW  LLLL  WWWW ####",
      "#  WWWW  LLLL  WWWW     #",
      "###                     #",
      "#                       #",
      "#    ###    ###    ###   #",
      "#                       #",
      "#                       #",
      "#########################",
    ], hint: "Mix & match! Freeze water, cool lava, create your path." },
    { rows: [
      "#########################",
      "#                    o G#",
      "#                  #####",
      "#    o                  #",
      "#   ###    LLLL         #",
      "#          LLLL         #",
      "#   WWWW         ###   #",
      "#   WWWW   o           #",
      "#   WWWW  ###          #",
      "#                      #",
      "#P     LLLL    WWWW    #",
      "###    LLLL    WWWW    #",
      "#      LLLL    WWWW    #",
      "#                    o #",
      "#               ###    #",
      "#########################",
    ], hint: "Complex level! Plan your freezing and cooling carefully." },
    { rows: [
      "#########################",
      "#o                    oG#",
      "#                  #####",
      "#  LLL  WWW  LLL  WWW  #",
      "#  LLL  WWW  LLL  WWW  #",
      "#                       #",
      "#  WWW  LLL  WWW  LLL  #",
      "#  WWW  LLL  WWW  LLL  #",
      "#                       #",
      "#  LLL  WWW  LLL  WWW  #",
      "#  LLL  WWW  LLL  WWW  #",
      "#P                   o #",
      "###                ### #",
      "#   o                   #",
      "#  ###                  #",
      "#########################",
    ], hint: "Checkerboard! Alternate freeze and cool to cross." },
  ];

  return levels.map(l => {
    const lev = parseLevelStr(l.rows);
    lev.hint = l.hint;
    return lev;
  });
}

// Audio
const audioCtxRef = { current: null as AudioContext | null };
function getAudio(): AudioContext { if (!audioCtxRef.current) audioCtxRef.current = new AudioContext(); return audioCtxRef.current; }
function playSound(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.08) {
  try { const ctx = getAudio(); const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur); o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + dur); } catch {}
}

export default function TemperaturePuzzle() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<"menu" | "playing" | "win">("menu");
  const [currentLevel, setCurrentLevel] = useState(0);
  const [mode, setMode] = useState<"freeze" | "heat">("freeze");
  const [orbs, setOrbs] = useState(0);
  const [totalOrbs, setTotalOrbs] = useState(0);
  const [deaths, setDeaths] = useState(0);
  const [energy, setEnergy] = useState(100);

  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const levelRef = useRef(currentLevel);
  levelRef.current = currentLevel;
  const modeRef = useRef<"freeze" | "heat">("freeze");
  const energyRef = useRef(100);
  const playerRef = useRef({ x: 0, y: 0, vx: 0, vy: 0, w: 14, h: 22, onGround: false, dead: false, facingRight: true });
  const keysRef = useRef<Set<string>>(new Set());
  const levelsRef = useRef<Level[]>(makeLevels());
  const orbsCollected = useRef<Set<string>>(new Set());
  const particlesRef = useRef<Particle[]>([]);
  const frameRef = useRef(0);
  const tickRef = useRef(0);

  const spawnParticles = (x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 2;
      particlesRef.current.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 15 + Math.random() * 20, maxLife: 35, color, size: 1 + Math.random() * 2 });
    }
  };

  const getTile = useCallback((col: number, row: number): TileType => {
    const level = levelsRef.current[levelRef.current];
    if (!level || row < 0 || row >= ROWS || col < 0 || col >= COLS) return 1;
    return level.map[row][col];
  }, []);

  const setTile = useCallback((col: number, row: number, val: TileType) => {
    const level = levelsRef.current[levelRef.current];
    if (!level || row < 0 || row >= ROWS || col < 0 || col >= COLS) return;
    level.map[row][col] = val;
  }, []);

  const resetLevel = useCallback((lvl: number) => {
    levelsRef.current = makeLevels();
    const level = levelsRef.current[lvl];
    if (!level) return;
    const p = playerRef.current;
    p.x = level.spawn.x * TILE + TILE / 2;
    p.y = level.spawn.y * TILE + TILE / 2;
    p.vx = 0; p.vy = 0; p.dead = false; p.onGround = false;
    orbsCollected.current.clear();
    particlesRef.current = [];
    tickRef.current = 0;
    energyRef.current = 100;
    setEnergy(100);
    modeRef.current = "freeze";
    setMode("freeze");
    let count = 0;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        if (level.map[r][c] === 7) count++;
    setTotalOrbs(count);
    setOrbs(0);
  }, []);

  const castAbility = useCallback(() => {
    if (energyRef.current < 10) return;
    const p = playerRef.current;
    const dir = p.facingRight ? 1 : -1;
    const centerCol = Math.floor(p.x / TILE) + dir;
    const range = 3;

    let affected = 0;
    for (let dc = 0; dc < range; dc++) {
      const col = centerCol + dc * dir;
      for (let dr = -1; dr <= 2; dr++) {
        const row = Math.floor(p.y / TILE) + dr;
        const t = getTile(col, row);
        if (modeRef.current === "freeze") {
          if (t === 2) { setTile(col, row, 4); affected++; spawnParticles(col * TILE + TILE / 2, row * TILE + TILE / 2, "#8cf", 3); }
        } else {
          if (t === 4) { setTile(col, row, 2); affected++; spawnParticles(col * TILE + TILE / 2, row * TILE + TILE / 2, "#48f", 3); }
          if (t === 3) { setTile(col, row, 5); affected++; spawnParticles(col * TILE + TILE / 2, row * TILE + TILE / 2, "#a50", 3); }
        }
      }
    }
    if (affected > 0) {
      energyRef.current = Math.max(0, energyRef.current - 8);
      setEnergy(Math.floor(energyRef.current));
      playSound(modeRef.current === "freeze" ? 1000 : 300, 0.15, modeRef.current === "freeze" ? "sine" : "sawtooth", 0.06);
    }
  }, [getTile, setTile]);

  const startGame = useCallback(() => {
    levelsRef.current = makeLevels();
    setCurrentLevel(0);
    levelRef.current = 0;
    setDeaths(0);
    resetLevel(0);
    setGameState("playing");
    stateRef.current = "playing";
  }, [resetLevel]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      keysRef.current.add(e.key.toLowerCase());
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase()) || ["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key)) e.preventDefault();
      if (audioCtxRef.current?.state === "suspended") audioCtxRef.current.resume();
      if (e.key.toLowerCase() === "q") { modeRef.current = "freeze"; setMode("freeze"); playSound(800, 0.05, "sine", 0.04); }
      if (e.key.toLowerCase() === "e" && stateRef.current === "playing") { 
        // If shift held, toggle mode. Otherwise cast.
        if (e.shiftKey) {
          modeRef.current = modeRef.current === "freeze" ? "heat" : "freeze";
          setMode(modeRef.current);
          playSound(modeRef.current === "freeze" ? 800 : 300, 0.05, "sine", 0.04);
        } else {
          modeRef.current = "heat"; setMode("heat"); playSound(300, 0.05, "sine", 0.04);
        }
      }
      if (e.key.toLowerCase() === "f") castAbility();
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [castAbility]);

  const isSolid = useCallback((t: TileType): boolean => {
    return t === 1 || t === 4 || t === 5;
  }, []);

  const tick = useCallback(() => {
    if (stateRef.current !== "playing") return;
    const p = playerRef.current;
    if (p.dead) return;
    const keys = keysRef.current;
    tickRef.current++;

    // Energy regen
    if (energyRef.current < 100) {
      energyRef.current = Math.min(100, energyRef.current + 0.1);
      if (tickRef.current % 10 === 0) setEnergy(Math.floor(energyRef.current));
    }

    // Movement
    if (keys.has("arrowleft") || keys.has("a")) { p.vx = -SPEED; p.facingRight = false; }
    else if (keys.has("arrowright") || keys.has("d")) { p.vx = SPEED; p.facingRight = true; }
    else p.vx *= 0.7;

    if ((keys.has(" ") || keys.has("arrowup") || keys.has("w")) && p.onGround) {
      p.vy = JUMP;
      p.onGround = false;
      playSound(350, 0.08, "sine", 0.05);
    }

    p.vy += GRAVITY;
    p.x += p.vx;

    // X collision
    const hw = p.w / 2;
    const hh = p.h / 2;
    const checkPoints = [
      { x: p.x - hw, y: p.y - hh },
      { x: p.x + hw, y: p.y - hh },
      { x: p.x - hw, y: p.y + hh },
      { x: p.x + hw, y: p.y + hh },
      { x: p.x - hw, y: p.y },
      { x: p.x + hw, y: p.y },
    ];
    for (const cp of checkPoints) {
      const col = Math.floor(cp.x / TILE);
      const row = Math.floor(cp.y / TILE);
      const t = getTile(col, row);
      if (isSolid(t)) {
        if (p.vx > 0) p.x = col * TILE - hw - 0.1;
        else if (p.vx < 0) p.x = (col + 1) * TILE + hw + 0.1;
        p.vx = 0;
      }
    }

    p.y += p.vy;
    p.onGround = false;

    const checkPoints2 = [
      { x: p.x - hw + 2, y: p.y - hh },
      { x: p.x + hw - 2, y: p.y - hh },
      { x: p.x - hw + 2, y: p.y + hh },
      { x: p.x + hw - 2, y: p.y + hh },
    ];
    for (const cp of checkPoints2) {
      const col = Math.floor(cp.x / TILE);
      const row = Math.floor(cp.y / TILE);
      const t = getTile(col, row);
      if (isSolid(t)) {
        if (p.vy > 0) { p.y = row * TILE - hh - 0.1; p.onGround = true; }
        else if (p.vy < 0) p.y = (row + 1) * TILE + hh + 0.1;
        p.vy = 0;
      }
    }

    // Check center tile
    const cc = Math.floor(p.x / TILE);
    const cr = Math.floor(p.y / TILE);
    const ct = getTile(cc, cr);

    // Lava / Water death
    if (ct === 3) {
      p.dead = true;
      spawnParticles(p.x, p.y, "#f80", 20);
      playSound(100, 0.3, "sawtooth", 0.1);
      setDeaths(d => d + 1);
      setTimeout(() => resetLevel(levelRef.current), 500);
      return;
    }
    if (ct === 2) {
      // Water slows & eventually drowns
      p.vy *= 0.5;
      p.vx *= 0.5;
      // Bubble particles
      if (tickRef.current % 10 === 0) spawnParticles(p.x, p.y - 10, "#48f", 1);
    }

    // Goal
    if (ct === 6) {
      spawnParticles(p.x, p.y, "#0f0", 30);
      playSound(600, 0.1); setTimeout(() => playSound(800, 0.1), 100); setTimeout(() => playSound(1000, 0.2), 200);
      const next = levelRef.current + 1;
      if (next >= levelsRef.current.length) {
        setGameState("win");
        stateRef.current = "win";
      } else {
        setCurrentLevel(next);
        levelRef.current = next;
        resetLevel(next);
      }
      return;
    }

    // Orbs
    if (ct === 7) {
      const key = `${cc},${cr}`;
      if (!orbsCollected.current.has(key)) {
        orbsCollected.current.add(key);
        setOrbs(o => o + 1);
        spawnParticles(cc * TILE + TILE / 2, cr * TILE + TILE / 2, "#ff0", 8);
        playSound(800, 0.1); setTimeout(() => playSound(1000, 0.1), 80);
      }
    }

    // Fall death
    if (p.y > H + 50) {
      p.dead = true;
      setDeaths(d => d + 1);
      playSound(100, 0.3, "sawtooth", 0.1);
      setTimeout(() => resetLevel(levelRef.current), 300);
    }

    // Bounds
    if (p.x < hw) p.x = hw;
    if (p.x > W - hw) p.x = W - hw;

    // Continuous cast if holding F
    if (keys.has("f") && tickRef.current % 8 === 0) castAbility();

    // Particles
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const pt = particlesRef.current[i];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.03; pt.life--;
      if (pt.life <= 0) particlesRef.current.splice(i, 1);
    }
  }, [getTile, isSolid, resetLevel, castAbility]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const p = playerRef.current;
    const level = levelsRef.current[levelRef.current];
    frameRef.current++;

    ctx.fillStyle = "#0c0e1a";
    ctx.fillRect(0, 0, W, H);

    if (!level) return;

    // Tiles
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = level.map[r][c];
        const x = c * TILE;
        const y = r * TILE;

        if (t === 1) {
          ctx.fillStyle = "#3a3a4a";
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = "#4a4a5a";
          ctx.lineWidth = 0.5;
          ctx.strokeRect(x, y, TILE, TILE);
        } else if (t === 2) {
          // Water
          const wave = Math.sin(frameRef.current * 0.04 + c * 0.5) * 2;
          ctx.fillStyle = `rgba(30,100,220,${0.6 + Math.sin(frameRef.current * 0.02 + c) * 0.1})`;
          ctx.fillRect(x, y + wave, TILE, TILE - wave);
          ctx.fillStyle = "rgba(100,180,255,0.3)";
          ctx.fillRect(x, y + wave, TILE, 3);
        } else if (t === 3) {
          // Lava
          const flicker = Math.sin(frameRef.current * 0.1 + c + r) * 0.15;
          ctx.fillStyle = `rgba(255,${80 + Math.sin(frameRef.current * 0.08 + c) * 40},0,${0.8 + flicker})`;
          ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = `rgba(255,200,50,${0.3 + flicker})`;
          ctx.fillRect(x, y, TILE, 4);
        } else if (t === 4) {
          // Ice
          ctx.fillStyle = `rgba(150,210,255,${0.7 + Math.sin(frameRef.current * 0.03 + c) * 0.1})`;
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = "rgba(200,230,255,0.5)";
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
          // Crystal lines
          ctx.strokeStyle = "rgba(255,255,255,0.2)";
          ctx.beginPath();
          ctx.moveTo(x + 4, y + 4);
          ctx.lineTo(x + TILE - 4, y + TILE - 4);
          ctx.moveTo(x + TILE - 4, y + 4);
          ctx.lineTo(x + 4, y + TILE - 4);
          ctx.stroke();
        } else if (t === 5) {
          // Obsidian
          ctx.fillStyle = "#2a1a2a";
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = "#4a2a4a";
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y, TILE, TILE);
        } else if (t === 6) {
          ctx.fillStyle = `rgba(0,255,0,${0.3 + Math.sin(frameRef.current * 0.05) * 0.2})`;
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = "#0f0";
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
          ctx.fillStyle = "#fff";
          ctx.font = "12px monospace";
          ctx.textAlign = "center";
          ctx.fillText("★", x + TILE / 2, y + TILE / 2 + 4);
        } else if (t === 7) {
          if (!orbsCollected.current.has(`${c},${r}`)) {
            const pulse = Math.sin(frameRef.current * 0.08 + c + r) * 2;
            ctx.fillStyle = "#ff0";
            ctx.beginPath();
            ctx.arc(x + TILE / 2, y + TILE / 2, 6 + pulse, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Player
    if (!p.dead) {
      const isInWater = getTile(Math.floor(p.x / TILE), Math.floor(p.y / TILE)) === 2;
      ctx.shadowColor = modeRef.current === "freeze" ? "#0af" : "#f80";
      ctx.shadowBlur = 10;
      ctx.fillStyle = isInWater ? "rgba(255,140,50,0.6)" : "#f80";
      ctx.fillRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
      ctx.shadowBlur = 0;

      // Eyes
      ctx.fillStyle = "#fff";
      const eyeX = p.facingRight ? p.x + 2 : p.x - 5;
      ctx.fillRect(eyeX, p.y - p.h / 2 + 5, 4, 4);
      ctx.fillStyle = "#000";
      ctx.fillRect(p.facingRight ? eyeX + 1 : eyeX, p.y - p.h / 2 + 6, 2, 2);

      // Mode indicator
      ctx.font = "10px monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = modeRef.current === "freeze" ? "#0af" : "#f80";
      ctx.fillText(modeRef.current === "freeze" ? "❄" : "🔥", p.x, p.y - p.h / 2 - 6);

      // Cast range preview
      if (keysRef.current.has("f")) {
        const dir = p.facingRight ? 1 : -1;
        const startCol = Math.floor(p.x / TILE) + dir;
        ctx.fillStyle = modeRef.current === "freeze" ? "rgba(0,170,255,0.1)" : "rgba(255,140,0,0.1)";
        for (let dc = 0; dc < 3; dc++) {
          const col = startCol + dc * dir;
          for (let dr = -1; dr <= 2; dr++) {
            const row = Math.floor(p.y / TILE) + dr;
            if (col >= 0 && col < COLS && row >= 0 && row < ROWS) {
              ctx.fillRect(col * TILE, row * TILE, TILE, TILE);
            }
          }
        }
      }
    }

    // Particles
    for (const pt of particlesRef.current) {
      ctx.globalAlpha = pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // HUD
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillRect(0, 0, W, 34);
    ctx.font = "12px monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "#fff";
    ctx.fillText(`Level ${levelRef.current + 1}/${levelsRef.current.length}`, 10, 22);
    ctx.fillStyle = "#ff0";
    ctx.fillText(`✦ ${orbs}/${totalOrbs}`, 150, 22);
    ctx.fillStyle = "#f55";
    ctx.fillText(`💀 ${deaths}`, 250, 22);

    // Mode
    ctx.fillStyle = modeRef.current === "freeze" ? "#0af" : "#f80";
    ctx.fillText(`Mode: ${modeRef.current === "freeze" ? "❄ FREEZE [Q]" : "🔥 HEAT [E]"}`, 330, 22);

    // Energy bar
    ctx.fillStyle = "#222";
    ctx.fillRect(560, 10, 120, 14);
    ctx.fillStyle = modeRef.current === "freeze" ? "#0af" : "#f80";
    ctx.fillRect(560, 10, 120 * (energyRef.current / 100), 14);
    ctx.strokeStyle = "#555";
    ctx.lineWidth = 1;
    ctx.strokeRect(560, 10, 120, 14);
    ctx.fillStyle = "#fff";
    ctx.font = "9px monospace";
    ctx.textAlign = "center";
    ctx.fillText(`⚡ ${Math.floor(energyRef.current)}%`, 620, 20);

    // Hint
    if (tickRef.current < 240) {
      const level2 = levelsRef.current[levelRef.current];
      ctx.globalAlpha = Math.max(0, 1 - tickRef.current / 240);
      ctx.fillStyle = "rgba(0,0,0,0.8)";
      ctx.fillRect(W / 2 - 280, H - 42, 560, 28);
      ctx.fillStyle = "#aaa";
      ctx.font = "11px monospace";
      ctx.textAlign = "center";
      ctx.fillText(level2.hint, W / 2, H - 25);
      ctx.globalAlpha = 1;
    }
  }, [orbs, totalOrbs, deaths, getTile]);

  // Game loop
  useEffect(() => {
    if (gameState !== "playing") return;
    let raf: number;
    const loop = () => {
      if (stateRef.current !== "playing") return;
      tick();
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [gameState, tick, draw]);

  // Menu/Win
  useEffect(() => {
    if (gameState === "playing") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#0c0e1a";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    if (gameState === "menu") {
      ctx.font = "bold 36px monospace";
      ctx.fillStyle = "#0af";
      ctx.fillText("🧊 Temperature Puzzle", W / 2, H / 2 - 60);
      ctx.font = "14px monospace";
      ctx.fillStyle = "#aaa";
      ctx.fillText("Arrow/WASD: Move | Space: Jump", W / 2, H / 2 - 10);
      ctx.fillText("Q: Freeze mode | E: Heat mode | F: Cast", W / 2, H / 2 + 12);
      ctx.fillStyle = "#0af";
      ctx.fillText("❄ Freeze water → ice (walkable)", W / 2, H / 2 + 42);
      ctx.fillStyle = "#f80";
      ctx.fillText("🔥 Heat lava → obsidian (walkable) | ice → water", W / 2, H / 2 + 62);
      ctx.fillStyle = "#0f0";
      ctx.font = "18px monospace";
      ctx.fillText("Click to Start", W / 2, H / 2 + 100);
    } else {
      ctx.font = "bold 36px monospace";
      ctx.fillStyle = "#0f0";
      ctx.fillText("🎉 All Levels Clear!", W / 2, H / 2 - 30);
      ctx.font = "14px monospace";
      ctx.fillStyle = "#ff0";
      ctx.fillText(`Deaths: ${deaths}`, W / 2, H / 2 + 10);
      ctx.fillStyle = "#0af";
      ctx.fillText("Click to Play Again", W / 2, H / 2 + 50);
    }
  }, [gameState, deaths]);

  const handleClick = () => {
    if (audioCtxRef.current?.state === "suspended") audioCtxRef.current.resume();
    if (gameState !== "playing") startGame();
  };

  return (
    <div style={{ background: "#050810", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: "monospace", color: "#eee" }}>
      <h1 style={{ margin: "0 0 8px", fontSize: 24, color: "#0af" }}>🧊 Temperature Puzzle</h1>
      <canvas ref={canvasRef} width={W} height={H} onClick={handleClick}
        style={{ border: "2px solid #1a2a4a", borderRadius: 8, cursor: "pointer", maxWidth: "100%", touchAction: "none" }} />
      {gameState === "playing" && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button onClick={() => { modeRef.current = "freeze"; setMode("freeze"); }}
            style={{ padding: "8px 20px", background: modeRef.current === "freeze" ? "#0af30" : "#1a1a2a", color: "#0af", border: "2px solid #0af", borderRadius: 6, cursor: "pointer", fontFamily: "monospace", fontSize: 14 }}>
            ❄ Freeze [Q]
          </button>
          <button onClick={() => { modeRef.current = "heat"; setMode("heat"); }}
            style={{ padding: "8px 20px", background: modeRef.current === "heat" ? "#f8030" : "#1a1a2a", color: "#f80", border: "2px solid #f80", borderRadius: 6, cursor: "pointer", fontFamily: "monospace", fontSize: 14 }}>
            🔥 Heat [E]
          </button>
          <button onClick={() => castAbility()}
            style={{ padding: "8px 20px", background: "#1a1a2a", color: "#ff0", border: "2px solid #ff0", borderRadius: 6, cursor: "pointer", fontFamily: "monospace", fontSize: 14 }}>
            ⚡ Cast [F]
          </button>
        </div>
      )}
      <div style={{ fontSize: 11, color: "#555", marginTop: 6 }}>
        WASD/Arrow: Move | Space: Jump | Q: Freeze | E: Heat | F: Cast ability
      </div>
    </div>
  );
}
