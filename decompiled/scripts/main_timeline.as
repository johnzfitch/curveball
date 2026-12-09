// Curveball.swf — Main Timeline Frame Scripts (SWF v5 / ActionScript 1.0)

// -----------------------------------------------------------------------------
// Frame 5 (Section: "Start" @ Frame 4) — Title screen idle
// -----------------------------------------------------------------------------
stop();

// -----------------------------------------------------------------------------
// Frame 15 (Section: "HighScores" @ Frame 14) — Fetch leaderboard from server
// -----------------------------------------------------------------------------
loading = "yes";
loadVariables("highscore.php", _parent);

// -----------------------------------------------------------------------------
// Frame 17 (Section: "HighScores") — Wait loop until loading == "no"
// -----------------------------------------------------------------------------
if (loading == "no") {
    gotoAndPlay(_currentframe + 1);
} else {
    gotoAndPlay(_currentframe - 1);
}

// -----------------------------------------------------------------------------
// Frame 19 (Section: "HighScores") — Display leaderboard
// -----------------------------------------------------------------------------
stop();

// -----------------------------------------------------------------------------
// Frame 44 (Section: "StartGame" @ Frame 36) — Initialize world state, level tables & sounds
// -----------------------------------------------------------------------------
world = new Object();
world.left = bounds._x;
world.right = bounds._x + bounds._width;
world.top = bounds._y;
world.bottom = bounds._y + bounds._height;
world.depth = 75;
world.speed = 2;
world.bounce = 1;
world.skillFactor = 17;
world.curveAmount = 50;
world.curveDecay = 0.01;
world.score = 0;
score = 0;
world.enemyLives = 3;
world.playerLives = 5;
world.level = 1;
level = "Level 1";
levelNumber = world.level;
world.bonus = 10;
world.bonusDisplay = 3000;
world.hitScore = 100;
world.curveBonus = 50;
world.superCurveBonus = 150;
world.accuracyBonus = 100;
world.hitDegrade = 10;
world.curveDegrade = 5;
world.superCurveDegrade = 15;
world.accuracyDegrade = 10;
bonusWord = "bonus:";
levelSkillFactor = new Array(17, 14, 11, 9, 7, 5, 3.5, 2.75, 2, 1);
levelSpeed = new Array(2, 2.33, 2.66, 3, 3.33, 3.66, 4, 4.33, 4.66, 6);
levelCurve = new Array(25, 22.5, 20, 17.5, 15, 12.5, 10, 10, 10, 10);
wallBounce1 = new Sound();
wallBounce1.attachSound("wallBounce1");
wallBounce2 = new Sound();
wallBounce2.attachSound("wallBounce2");
pPaddleBounce = new Sound();
pPaddleBounce.attachSound("pPaddleBounce");
ePaddleBounce = new Sound();
ePaddleBounce.attachSound("ePaddleBounce");
missSound = new Sound();
missSound.attachSound("missSound");
globalSound = new Sound();
globalSound.attachSound(_root);
globalSound.setVolume(80);

// -----------------------------------------------------------------------------
// Frame 90 (Section: "Level" @ Frame 45) — Apply level parameters & reset per-level bonuses
// -----------------------------------------------------------------------------
tellTarget (enemyLives) {
    gotoAndPlay("L" + _parent.world.enemyLives);
}
tellTarget (playerLives) {
    gotoAndPlay("L" + _parent.world.playerLives);
}
world.speed = levelSpeed[world.level - 1];
world.skillFactor = levelSkillFactor[world.level - 1];
world.curveAmount = levelCurve[world.level - 1];
world.hitScore = 100;
world.curveBonus = 50;
world.superCurveBonus = 150;
world.accuracyBonus = 100;
world.bonusDisplay = 3000;
bonusScore = world.bonusDisplay;
world.bonus = 10;

// -----------------------------------------------------------------------------
// Frame 96 (Section: "Serve" @ Frame 91) — Pause main timeline during active rally
// -----------------------------------------------------------------------------
stop();

// -----------------------------------------------------------------------------
// Frame 101 (Section: "GameOver" @ Frame 97) — Check if score qualifies for leaderboard
// -----------------------------------------------------------------------------
loading = "yes";
loadVariables("checkscore.php?Score=" + world.score + "&Level=" + world.level, _parent);

// -----------------------------------------------------------------------------
// Frame 103 (Section: "GameOver") — Wait for server response & route to Winner or End
// -----------------------------------------------------------------------------
if (loading == "no") {
    if (winner > 0) {
        winner = null;
        gotoAndPlay(104); // label: "Winner"
    } else if (winner == 0) {
        winner = null;
        gotoAndPlay(111); // label: "End"
    }
} else {
    gotoAndPlay(_currentframe - 1);
}

// -----------------------------------------------------------------------------
// Frame 108 (Section: "Winner" @ Frame 104) — High-score name entry screen
// -----------------------------------------------------------------------------
stop();

// -----------------------------------------------------------------------------
// Frame 110 (Section: "Submit" @ Frame 109) — Wait for score submission & go to HighScores
// -----------------------------------------------------------------------------
if (loading == "no") {
    gotoAndPlay(14); // label: "HighScores"
} else {
    gotoAndPlay(_currentframe - 1);
}

// -----------------------------------------------------------------------------
// Frame 115 (Section: "End" @ Frame 111) — Non-qualifying Game Over screen
// -----------------------------------------------------------------------------
stop();
