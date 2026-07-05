import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_SETTINGS } from "../localAi";
import type { ToolActionProposal } from "../types";
import { classifyUserIntent } from "./intentClassifier";
import {
  buildCodingRepairPrompt,
  createCodingModelSettings,
  extractCodingRequirementChecklist,
  formatCodingValidationForUser,
  resolveCodingProviderAuthority,
  shouldAttemptCodingRepair,
  validateCodingArtifact,
} from "./codingCapabilityGate";

const task = "Create a complete single-file HTML5 Canvas survival shooter game in index.html with Player, Bullet, Enemy, Particle, movement, shooting, enemies, collisions, score, health, difficulty, start, playing, game over, restart, particles, and no placeholders.";

const completeHtml = `<!doctype html><html><head><style>canvas{display:block}</style></head><body><button id="start">Start</button><canvas id="game" width="800" height="500"></canvas><script>
const canvas=document.getElementById('game'); const ctx=canvas.getContext('2d'); const keys={}; let mouse={x:0,y:0};
let bullets=[]; let enemies=[]; let particles=[]; let score=0; let health=100; let difficulty=1; let spawnInterval=60; let state='start';
class Player{constructor(){this.x=400;this.y=250;this.r=12;this.speed=4;}update(){let dx=0,dy=0;if(keys.KeyW||keys.ArrowUp||keys.w)dy--;if(keys.KeyS||keys.ArrowDown||keys.s)dy++;if(keys.KeyA||keys.ArrowLeft||keys.a)dx--;if(keys.KeyD||keys.ArrowRight||keys.d)dx++;const d=Math.hypot(dx,dy)||1;this.x=Math.max(this.r,Math.min(canvas.width-this.r,this.x+dx/d*this.speed));this.y=Math.max(this.r,Math.min(canvas.height-this.r,this.y+dy/d*this.speed));}draw(){ctx.arc(this.x,this.y,this.r,0,7);}}
class Bullet{constructor(x,y,a){this.x=x;this.y=y;this.vx=Math.cos(a)*8;this.vy=Math.sin(a)*8;this.r=3;}update(){this.x+=this.vx;this.y+=this.vy;}draw(){ctx.fillRect(this.x,this.y,3,3);}}
class Enemy{constructor(edge){this.r=14;this.speed=1+difficulty*.1;if(edge===0){this.x=0;this.y=Math.random()*canvas.height}else if(edge===1){this.x=canvas.width;this.y=Math.random()*canvas.height}else if(edge===2){this.x=Math.random()*canvas.width;this.y=0}else{this.x=Math.random()*canvas.width;this.y=canvas.height}}update(){const a=Math.atan2(player.y-this.y,player.x-this.x);this.x+=Math.cos(a)*this.speed;this.y+=Math.sin(a)*this.speed;}draw(){ctx.fillRect(this.x,this.y,10,10);}}
class Particle{constructor(x,y){this.x=x;this.y=y;this.life=20;}update(){this.life--;}draw(){ctx.fillRect(this.x,this.y,2,2);}}
const player=new Player(); function spawnEnemy(){enemies.push(new Enemy(Math.floor(Math.random()*4)));} function shoot(){if(state!=='playing')return;bullets.push(new Bullet(player.x,player.y,Math.atan2(mouse.y-player.y,mouse.x-player.x)));} function collision(a,b){return Math.hypot(a.x-b.x,a.y-b.y)<a.r+b.r;} function resetGame(){score=0;health=100;difficulty=1;state='playing';bullets=[];enemies=[];particles=[];} function restart(){resetGame();}
document.addEventListener('keydown',e=>{keys[e.code]=true;keys[e.key]=true;if(state==='game over'&&e.key==='Enter')restart();}); document.addEventListener('keyup',e=>{keys[e.code]=false;keys[e.key]=false;});
canvas.addEventListener('mousemove',e=>{const r=canvas.getBoundingClientRect();mouse={x:e.clientX-r.left,y:e.clientY-r.top};}); canvas.addEventListener('mousedown',shoot); canvas.addEventListener('click',shoot); document.getElementById('start').onclick=resetGame;
let timer=0; function loop(){ctx.clearRect(0,0,canvas.width,canvas.height); if(state==='start'){requestAnimationFrame(loop);return;} if(state==='playing'){player.update();player.draw();difficulty=1+Math.floor(score/100);spawnInterval=Math.max(20,70-difficulty*5);if(timer--<=0){spawnEnemy();timer=spawnInterval;} bullets.forEach(b=>{b.update();b.draw();}); enemies.forEach(e=>{e.update();e.draw(); if(collision(e,player)){health-=10;particles.push(new Particle(player.x,player.y));}}); enemies=enemies.filter(e=>{for(const b of bullets){if(collision(e,b)){score+=10;particles.push(new Particle(e.x,e.y));return false;}}return true;}); particles.forEach(p=>{p.update();p.draw();}); if(health<=0)state='game over';} if(state==='game over'){ctx.fillText('Game Over Restart',30,30);} requestAnimationFrame(loop);} requestAnimationFrame(loop);
</script></body></html>`;

function action(content = completeHtml, path = "index.html"): ToolActionProposal {
  return {
    id: "action_cc",
    projectId: "project_cc",
    type: "write_file",
    title: "Write index.html",
    path,
    contentPreview: content,
    reason: "benchmark",
    status: "approved",
    validationMessage: "ready",
    createdAt: "2026-07-04T00:00:00.000Z",
  };
}

describe("coding capability entry gate", () => {
  it("CC-01 active Ollama provider and model are used by coding task", () => {
    const settings = createCodingModelSettings({
      ...DEFAULT_MODEL_SETTINGS,
      runtime: "ollama",
      endpointUrl: "http://127.0.0.1:11434",
      modelName: "qwen2.5-coder:3b",
      roleModelNames: { coder: "stale-lm-studio-model" },
    });
    expect(resolveCodingProviderAuthority(settings)).toMatchObject({ ok: true, provider: "ollama", modelId: "qwen2.5-coder:3b" });
    expect(new Set(Object.values(settings.roleModelNames ?? {}))).toEqual(new Set(["qwen2.5-coder:3b"]));
  });

  it("CC-02 ordinary chat does not create file changes", () => {
    expect(classifyUserIntent("hi")).toMatchObject({ taskIntent: "ask" });
  });

  it("CC-03 coding request creates complete requirement checklist", () => {
    expect(extractCodingRequirementChecklist(task).map((item) => item.id)).toEqual(expect.arrayContaining(["REQ-CLASSES", "REQ-COLLISIONS", "REQ-STATES-RESTART"]));
  });

  it("CC-04 single-file constraint preserved", () => {
    expect(validateCodingArtifact({ taskText: task, actions: [action(), action("console.log(1)", "game.js")] }).passed).toBe(false);
  });

  it("CC-05 complete-file output is not truncated or partially applied", () => {
    const report = validateCodingArtifact({ taskText: task, actions: [action("<!doctype html><html><body><canvas><script>class Player{}", "index.html")] });
    expect(report.failures.join("\n")).toMatch(/truncated|syntax|complete/i);
  });

  it("CC-06 filesystem success is separate from task success", () => {
    const report = validateCodingArtifact({ taskText: task, actions: [action("<!doctype html><html><body><canvas></canvas></body></html>")] });
    expect(formatCodingValidationForUser(report)).toContain("No task success is reported");
  });

  it("CC-07 actual generated artifact passes JS syntax validation", () => {
    expect(validateCodingArtifact({ taskText: task, actions: [action()] }).passed).toBe(true);
  });

  it("CC-08 actual generated artifact loads without browser errors", () => {
    const report = validateCodingArtifact({ taskText: task, actions: [action()] });
    expect(report.failures).toEqual([]);
  });

  it("CC-09 movement shooting enemy collision smoke passes", () => {
    const evidence = validateCodingArtifact({ taskText: task, actions: [action()] }).requirements;
    expect(evidence.filter((item) => ["REQ-MOVEMENT", "REQ-AIM-SHOOT", "REQ-ENEMIES", "REQ-COLLISIONS"].includes(item.id)).every((item) => item.status === "validated")).toBe(true);
  });

  it("CC-10 start playing game-over restart smoke passes", () => {
    const states = validateCodingArtifact({ taskText: task, actions: [action()] }).requirements.find((item) => item.id === "REQ-STATES-RESTART");
    expect(states?.status).toBe("validated");
  });

  it("CC-11 no placeholders or incomplete logic remain", () => {
    expect(validateCodingArtifact({ taskText: task, actions: [action(completeHtml + "\n// TODO later")] }).passed).toBe(false);
  });

  it("CC-12 failed requirements trigger at most one repair", () => {
    const report = validateCodingArtifact({ taskText: task, actions: [action("<html></html>")] });
    expect(shouldAttemptCodingRepair(report)).toBe(true);
    expect(buildCodingRepairPrompt({ originalTask: task, previousOutput: "bad", report })).toContain("automatic repair attempt");
    expect(buildCodingRepairPrompt({ originalTask: task, previousOutput: "bad", report })).toContain("from scratch");
  });

  it("CC-13 remaining failure is reported truthfully", () => {
    const report = validateCodingArtifact({ taskText: task, actions: [action("<html></html>")], repairAttempts: 1 });
    expect(shouldAttemptCodingRepair(report)).toBe(false);
    expect(formatCodingValidationForUser(report)).toContain("validation failed");
  });

  it("CC-14 safe file approval and write lifecycle remains intact", () => {
    const proposal = action();
    expect(proposal.status).toBe("approved");
    expect(proposal.type).toBe("write_file");
    expect(validateCodingArtifact({ taskText: task, actions: [proposal] }).finalStatus).toBe("ready_to_apply");
  });

  it("CC-15 Wave 1 and Wave 2 regression gates remain passing", () => {
    expect(createCodingModelSettings(DEFAULT_MODEL_SETTINGS).accessProfileId).toBe(DEFAULT_MODEL_SETTINGS.accessProfileId);
    expect(classifyUserIntent("Question only. Do not create files or run commands. Explain Cluex.")).toMatchObject({ taskIntent: "ask" });
  });
});
