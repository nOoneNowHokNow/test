import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_SETTINGS } from "../localAi";
import type { LocalModelSettings, ToolActionProposal } from "../types";
import {
  buildCodingRepairPrompt,
  createBoundedArtifactRetryPlan,
  createCodingModelSettings,
  extractCodingRequirementChecklist,
  formatCodingValidationForUser,
  resolveCodingProviderAuthority,
  shouldAttemptCodingRepair,
  validateCodingArtifact,
} from "./codingCapabilityGate";

const benchmarkPrompt = [
  "Create a complete single-file HTML5 Canvas survival shooter game in index.html.",
  "Requirements:",
  "1. Use only one file: index.html.",
  "2. Implement Player, Bullet, Enemy, and Particle classes.",
  "3. WASD and Arrow movement with diagonal movement and bounds.",
  "4. Mouse aim and click shooting.",
  "5. Enemies spawn from the canvas edges and chase the player.",
  "6. Bullet-enemy and enemy-player collision.",
  "7. Score, health, difficulty scaling.",
  "8. Start, Playing, Game Over, Restart states.",
  "9. Hit particles.",
  "No placeholders.",
].join("\n");

function writeAction(content: string, path = "index.html"): ToolActionProposal {
  return {
    id: "action_1",
    projectId: "project_1",
    type: "write_file",
    title: "Write index.html",
    path,
    contentPreview: content,
    reason: "Create the requested artifact.",
    status: "approved",
    validationMessage: "ready",
    createdAt: "2026-07-04T00:00:00.000Z",
  };
}

function completeSurvivalShooterHtml(): string {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Survival Shooter</title><style>canvas{background:#101820}</style></head>
<body>
<button id="startButton">Start</button><canvas id="game" width="800" height="500"></canvas>
<script>
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const keys = {};
let mouse = { x: 400, y: 250 };
let bullets = [];
let enemies = [];
let particles = [];
let score = 0;
let health = 100;
let difficulty = 1;
let state = 'start';
class Player {
  constructor(){ this.x=400; this.y=250; this.r=14; this.speed=4; }
  update(){
    let dx = 0, dy = 0;
    if(keys.KeyW || keys.ArrowUp || keys.w) dy -= 1;
    if(keys.KeyS || keys.ArrowDown || keys.s) dy += 1;
    if(keys.KeyA || keys.ArrowLeft || keys.a) dx -= 1;
    if(keys.KeyD || keys.ArrowRight || keys.d) dx += 1;
    const length = Math.hypot(dx, dy) || 1;
    this.x = Math.max(this.r, Math.min(canvas.width - this.r, this.x + dx / length * this.speed));
    this.y = Math.max(this.r, Math.min(canvas.height - this.r, this.y + dy / length * this.speed));
  }
  draw(){ ctx.fillStyle='#66d9ef'; ctx.beginPath(); ctx.arc(this.x,this.y,this.r,0,Math.PI*2); ctx.fill(); }
}
class Bullet {
  constructor(x,y,angle){ this.x=x; this.y=y; this.vx=Math.cos(angle)*8; this.vy=Math.sin(angle)*8; this.r=4; }
  update(){ this.x += this.vx; this.y += this.vy; }
  draw(){ ctx.fillStyle='#ffd166'; ctx.beginPath(); ctx.arc(this.x,this.y,this.r,0,Math.PI*2); ctx.fill(); }
}
class Enemy {
  constructor(edge){
    this.r = 16; this.speed = 1.2 + difficulty * 0.15;
    if(edge === 0){ this.x = 0; this.y = Math.random()*canvas.height; }
    else if(edge === 1){ this.x = canvas.width; this.y = Math.random()*canvas.height; }
    else if(edge === 2){ this.x = Math.random()*canvas.width; this.y = 0; }
    else { this.x = Math.random()*canvas.width; this.y = canvas.height; }
  }
  update(){
    const angle = Math.atan2(player.y - this.y, player.x - this.x);
    this.x += Math.cos(angle) * this.speed; this.y += Math.sin(angle) * this.speed;
  }
  draw(){ ctx.fillStyle='#ef476f'; ctx.beginPath(); ctx.arc(this.x,this.y,this.r,0,Math.PI*2); ctx.fill(); }
}
class Particle {
  constructor(x,y){ this.x=x; this.y=y; this.life=30; this.vx=Math.random()*4-2; this.vy=Math.random()*4-2; }
  update(){ this.x += this.vx; this.y += this.vy; this.life--; }
  draw(){ ctx.fillStyle='white'; ctx.fillRect(this.x,this.y,2,2); }
}
const player = new Player();
function spawnEnemy(){ const edge = Math.floor(Math.random()*4); enemies.push(new Enemy(edge)); }
function shoot(){ if(state !== 'playing') return; const angle = Math.atan2(mouse.y-player.y, mouse.x-player.x); bullets.push(new Bullet(player.x, player.y, angle)); }
function hit(a,b){ return Math.hypot(a.x-b.x, a.y-b.y) < a.r + b.r; }
function resetGame(){ bullets=[]; enemies=[]; particles=[]; score=0; health=100; difficulty=1; state='playing'; }
document.addEventListener('keydown', e => { keys[e.code]=true; keys[e.key]=true; if(state === 'game over' && e.key === 'Enter') restart(); });
document.addEventListener('keyup', e => { keys[e.code]=false; keys[e.key]=false; });
canvas.addEventListener('mousemove', e => { const rect=canvas.getBoundingClientRect(); mouse.x=e.clientX-rect.left; mouse.y=e.clientY-rect.top; });
canvas.addEventListener('mousedown', shoot);
canvas.addEventListener('click', shoot);
document.getElementById('startButton').addEventListener('click', () => resetGame());
function restart(){ resetGame(); }
let spawnTimer = 0;
function loop(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(state === 'start'){ ctx.fillText('Start', 30, 40); requestAnimationFrame(loop); return; }
  if(state === 'playing'){
    player.update(); player.draw();
    spawnTimer--; difficulty = 1 + Math.floor(score / 100);
    const spawnInterval = Math.max(25, 90 - difficulty * 8);
    if(spawnTimer <= 0){ spawnEnemy(); spawnTimer = spawnInterval; }
    bullets.forEach(b => { b.update(); b.draw(); });
    enemies.forEach(e => { e.update(); e.draw(); if(hit(e, player)){ health -= 10; particles.push(new Particle(player.x, player.y)); } });
    enemies = enemies.filter(enemy => {
      for(const bullet of bullets){ if(hit(enemy, bullet)){ score += 10; particles.push(new Particle(enemy.x, enemy.y)); return false; } }
      return true;
    });
    particles.forEach(p => { p.update(); p.draw(); });
    particles = particles.filter(p => p.life > 0);
    ctx.fillText('Score '+score+' Health '+health+' Difficulty '+difficulty, 20, 20);
    if(health <= 0) state = 'game over';
  }
  if(state === 'game over'){ ctx.fillText('Game Over - Restart', 200, 220); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>`;
}

describe("coding capability gate", () => {
  it("uses the selected Ollama model for every coding role and rejects stale LM Studio authority", () => {
    const staleSettings: LocalModelSettings = {
      ...DEFAULT_MODEL_SETTINGS,
      runtime: "ollama",
      endpointUrl: "http://127.0.0.1:11434",
      modelName: "qwen2.5-coder:3b",
      roleModelNames: {
        coder: "lm-studio-stale-model",
        planner: "lm-studio-stale-model",
        reviewer: "lm-studio-stale-model",
      },
    };

    const codingSettings = createCodingModelSettings(staleSettings);
    expect(Object.values(codingSettings.roleModelNames ?? {})).toEqual(
      expect.arrayContaining(["qwen2.5-coder:3b"]),
    );
    expect(new Set(Object.values(codingSettings.roleModelNames ?? {}))).toEqual(new Set(["qwen2.5-coder:3b"]));
    expect(codingSettings.maxOutputTokens).toBeGreaterThanOrEqual(8192);
    expect(resolveCodingProviderAuthority(codingSettings)).toMatchObject({
      ok: true,
      provider: "ollama",
      modelId: "qwen2.5-coder:3b",
    });

    const lmStudioSettings: LocalModelSettings = {
      ...DEFAULT_MODEL_SETTINGS,
      runtime: "lm-studio",
      endpointUrl: "http://127.0.0.1:1234/v1/chat/completions",
    };
    expect(resolveCodingProviderAuthority(lmStudioSettings).ok).toBe(false);
  });

  it("extracts the medium game checklist instead of treating the task as a generic write", () => {
    const checklist = extractCodingRequirementChecklist(benchmarkPrompt);
    expect(checklist.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        "REQ-SINGLE-FILE",
        "REQ-CLASSES",
        "REQ-MOVEMENT",
        "REQ-AIM-SHOOT",
        "REQ-ENEMIES",
        "REQ-COLLISIONS",
        "REQ-STATES-RESTART",
        "REQ-NO-PLACEHOLDERS",
      ]),
    );
  });

  it("passes a complete single-file survival shooter artifact", () => {
    const report = validateCodingArtifact({
      taskText: benchmarkPrompt,
      actions: [writeAction(completeSurvivalShooterHtml())],
    });

    expect(report.passed).toBe(true);
    expect(report.finalStatus).toBe("ready_to_apply");
    expect(report.requirements.every((requirement) => requirement.status === "validated")).toBe(true);
  });

  it("fails truncated or placeholder artifacts before file lifecycle success can be reported", () => {
    const report = validateCodingArtifact({
      taskText: benchmarkPrompt,
      actions: [
        writeAction(`<!doctype html><html><body><canvas id="game"></canvas><script>
class Player {}
// TODO: game logic goes here
`, "index.html"),
      ],
    });

    expect(report.passed).toBe(false);
    expect(report.failures.join("\n")).toMatch(/placeholder|truncated|REQ-NO-PLACEHOLDERS/i);
    expect(formatCodingValidationForUser(report)).toContain("No task success is reported");
  });

  it("enforces single-file index.html output", () => {
    const report = validateCodingArtifact({
      taskText: benchmarkPrompt,
      actions: [
        writeAction(completeSurvivalShooterHtml(), "index.html"),
        writeAction("console.log('split')", "game.js"),
      ],
    });

    expect(report.passed).toBe(false);
    expect(report.failures.join("\n")).toContain("Expected exactly one write_file action");
  });

  it("allows at most one bounded repair prompt", () => {
    const failed = validateCodingArtifact({
      taskText: benchmarkPrompt,
      actions: [writeAction("<!doctype html><html><body><canvas></canvas></body></html>")],
    });
    expect(shouldAttemptCodingRepair(failed)).toBe(true);
    const repairedOnce = validateCodingArtifact({
      taskText: benchmarkPrompt,
      actions: [writeAction("<!doctype html><html><body><canvas></canvas></body></html>")],
      repairAttempts: 1,
    });
    expect(shouldAttemptCodingRepair(repairedOnce)).toBe(false);
    expect(buildCodingRepairPrompt({
      originalTask: benchmarkPrompt,
      previousOutput: "bad output",
      report: failed,
    })).toContain("only automatic repair attempt");
  });

  it("uses one full regeneration retry instead of uncontrolled continuation", () => {
    const failed = validateCodingArtifact({
      taskText: benchmarkPrompt,
      actions: [writeAction("<!doctype html><html><body><canvas></canvas><script>")],
    });

    expect(createBoundedArtifactRetryPlan(failed)).toEqual({
      attemptsAllowed: 1,
      canCombineContinuation: false,
      mode: "full_regeneration",
      reason: expect.stringContaining("regenerated once"),
    });
  });
});
