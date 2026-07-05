export type HtmlQualityIssue = {
  severity: "error" | "warning";
  message: string;
};

export type HtmlQualityReport = {
  passed: boolean;
  issues: HtmlQualityIssue[];
  summary: string;
};

const GAME_KEYWORDS = [
  "game",
  "player",
  "score",
  "obstacle",
  "enemy",
  "jump",
  "canvas",
  "requestAnimationFrame",
  "setInterval",
  "gameOver",
  "restart",
  "playAgain",
  "highScore",
  "highscore",
  "localStorage",
  "collision",
  "เกม",
  "คะแนน",
  "อุปสรรค",
];

export function validateHtmlQuality(
  html: string,
  isGame: boolean = false,
): HtmlQualityReport {
  const issues: HtmlQualityIssue[] = [];
  const lower = html.toLowerCase();

  if (!lower.includes("<!doctype") && !lower.includes("<html")) {
    issues.push({
      severity: "error",
      message: "Missing <!doctype> or <html> declaration.",
    });
  }

  if (!lower.includes("</html>")) {
    issues.push({
      severity: "error",
      message: "Missing closing </html> tag.",
    });
  }

  const hasBodyClose = lower.includes("</body>");
  const hasHtmlClose = lower.includes("</html>");

  if (!lower.includes("<body") && !lower.includes("<canvas")) {
    issues.push({
      severity: "warning",
      message: "No <body> or <canvas> element found.",
    });
  }

  if (isGame) {
    validateGameHtml(html, lower, issues);
  }

  if (!hasBodyClose && hasHtmlClose) {
    issues.push({
      severity: "warning",
      message: "Closing </html> found without </body> — content may be incomplete.",
    });
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return {
    passed: errors.length === 0,
    issues,
    summary: [
      errors.length > 0 ? `${errors.length} error${errors.length === 1 ? "" : "s"}` : "",
      warnings.length > 0 ? `${warnings.length} warning${warnings.length === 1 ? "" : "s"}` : "",
      errors.length === 0 && warnings.length === 0 ? "HTML looks complete." : "",
    ]
      .filter(Boolean)
      .join(", "),
  };
}

function validateGameHtml(html: string, lower: string, issues: HtmlQualityIssue[]): void {
  const isLikelyGame = GAME_KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()));
  if (!isLikelyGame) return;

  if (!lower.includes("<canvas")) {
    issues.push({
      severity: "warning",
      message: "No <canvas> element found for a game render target.",
    });
  }

  if (!lower.includes("requestanimationframe") && !lower.includes("setinterval")) {
    issues.push({
      severity: "warning",
      message: "No game loop (requestAnimationFrame or setInterval) detected.",
    });
  }

  if (lower.includes("addeventlistener") && !/(keydown|keyup|keypress)/i.test(lower)) {
    issues.push({
      severity: "warning",
      message: "No keydown/keyup event listener for keyboard input.",
    });
  }

  if (
    lower.includes("localstorage") &&
    !/(getitem|setitem)\(.*(highscore|high_score|topscore)/i.test(lower)
  ) {
    issues.push({
      severity: "warning",
      message: "localStorage referenced but no highScore getItem/setItem pattern found.",
    });
  }

  if (
    lower.includes("document.getelementbyid") &&
    lower.includes("score") &&
    !lower.includes("id=\"score") &&
    !lower.includes("id='score")
  ) {
    issues.push({
      severity: "error",
      message: "JS references 'score' but no DOM element with id='score' exists.",
    });
  }

  if (
    lower.includes("document.getelementbyid") &&
    lower.includes("highscore") &&
    !lower.includes("id=\"highscore") &&
    !lower.includes("id='highscore") &&
    !lower.includes("id=\"hs") &&
    !lower.includes("id='hs")
  ) {
    issues.push({
      severity: "error",
      message: "JS references 'highScore' but no DOM element with id='highScore' or similar exists.",
    });
  }

  if (lower.includes("gameover") || lower.includes("game over")) {
    if (
      !/(restart|play\s*again|try\s*again|new\s*game|replay|เริ่มใหม่|เล่นใหม่)/i.test(lower)
    ) {
      issues.push({
        severity: "warning",
        message: "Game Over present but no restart/play-again trigger found.",
      });
    }
  }

  if (lower.includes("collision") || lower.includes("collide")) {
    if (!lower.includes("gameover") && !lower.includes("game over")) {
      issues.push({
        severity: "warning",
        message: "Collision logic detected but no Game Over state.",
      });
    }
  }

  if (
    lower.includes("obstacle") &&
    !/(move|translate|speed|velocity|position\s*[+\-]=|x\s*[+\-]=|left\s*=)/i.test(lower)
  ) {
    issues.push({
      severity: "warning",
      message: "Obstacles referenced but no movement/translation logic found.",
    });
  }
}

export function repairGameHtml(html: string, issues: HtmlQualityIssue[]): string | null {
  if (!html || issues.every((i) => i.severity !== "error")) return null;

  let repaired = html;

  for (const issue of issues) {
    if (issue.severity !== "error") continue;

    if (issue.message.includes("score") && issue.message.includes("DOM element")) {
      if (!repaired.includes('id="score"') && !repaired.includes("id='score'")) {
        repaired = repaired.replace(
          /(<body[^>]*>)/i,
          `$1\n  <div id="score">0</div>\n  <div id="highScore">High: 0</div>`,
        );
      }
    }

    if (issue.message.includes("highScore") && issue.message.includes("DOM element")) {
      if (
        !repaired.includes('id="highScore"') &&
        !repaired.includes("id='highScore'") &&
        !repaired.includes('id="hs"') &&
        !repaired.includes("id='hs'")
      ) {
        repaired = repaired.replace(
          /(<body[^>]*>)/i,
          `$1\n  <div id="highScore">High: 0</div>`,
        );
      }
    }
  }

  if (
    !repaired.includes("<!doctype") &&
    !repaired.toLowerCase().startsWith("<!doctype")
  ) {
    repaired = `<!doctype html>\n${repaired}`;
  }

  if (
    !repaired.includes("gameOver") &&
    !repaired.includes("game over") &&
    repaired.includes("collision")
  ) {
    repaired = repaired.replace(
      /(<\/script>\s*<\/body>)/i,
      `
  // Game Over injection
  if (!window.gameOver) {
    let gOvr = false;
    const origRAF = window.requestAnimationFrame;
    window.requestAnimationFrame = function(cb) {
      if (gOvr) { alert('Game Over'); return; }
      origRAF(cb);
    };
  }
$1`,
    );
  }

  return repaired !== html ? repaired : null;
}
