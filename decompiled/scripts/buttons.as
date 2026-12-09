// Curveball.swf — UI Button Scripts (DefineButton2)

// Button 12 ("start game", Main Frame 1)
on (release) {
    tellTarget (_parent) {
        gotoAndPlay("StartGame");
    }
}

// Button 14 ("high scores", Main Frame 1)
on (release) {
    tellTarget (_parent) {
        gotoAndPlay("HighScores");
    }
}

// Button 21 ("main menu", Main Frame 15 & Frame 111)
on (release) {
    tellTarget (_parent) {
        gotoAndPlay("Start");
    }
}

// Button 87 ("submit", inside Sprite 90 on Main Frame 104 "Winner")
on (release) {
    if (Name != "enter here") {
        _parent.loading = "yes";
        alg = _parent.world.level + Name + _parent.world.score + "a83l9xj";
        loadVariables("enterscore.php?Score=" + _parent.world.score + "&Level=" + _parent.world.level + "&Name=" + Name + "&alg=" + alg, _parent);
    }
    tellTarget (_parent) {
        gotoAndPlay("Submit");
    }
}
