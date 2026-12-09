// Curveball.swf — Enemy AI Paddle ('enemyPaddle', Sprite 75, placed on Main Frame 91, depth 13)
// Tracks ball (x, y) with exponential smoothing divisor `skillFactor` when ball
// approaches (ballDirZ > 0), and drifts back to center (divisor 15) otherwise.

onClipEvent (load) {
    skillFactor = _parent.world.skillFactor;
    wleft = _parent.world.left;
    wright = _parent.world.right;
    wtop = _parent.world.top;
    wbottom = _parent.world.bottom;
    wdepth = _parent.world.depth;
    wl = wleft;
    wr = wright;
    wt = wtop;
    wb = wbottom;
    wx = (wright - wleft) / 2 + wleft;
    wy = (wbottom - wtop) / 2 + wtop;
    myPos = new Object();
    myPos.x = wx;
    myPos.y = wy;
    myPos.z = 75;
    oldPos = new Object();
    oldPos.x = myPos.x;
    oldPos.y = myPos.y;
    VisPos = new Object();
    VisPos.x = myPos.x;
    VisPos.y = myPos.y;
    mySpeed = new Object();
    mySpeed.x = 0;
    mySpeed.y = 0;
    m = 100;
    f = 0.8;
    swidth = _width;
    sheight = _height;
    varA = 31.066017;
    VisPos.x = wx - (wx - myPos.x) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    VisPos.y = wy - (wy - myPos.y) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _x = VisPos.x;
    _y = VisPos.y;
    _width = swidth * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _height = sheight * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    growshrink = 0;
}

onClipEvent (enterFrame) {
    bPosX = _parent.ballPosX;
    bPosY = _parent.ballPosY;
    bDirZ = _parent.ballDirZ;
    if (bDirZ > 0) {
        myTarX = bPosX;
        myTarY = bPosY;
        myPos.x = myPos.x - (myPos.x - myTarX) / skillFactor;
        myPos.y = myPos.y - (myPos.y - myTarY) / skillFactor;
    } else {
        myTarX = wx;
        myTarY = wy;
        myPos.x = myPos.x - (myPos.x - myTarX) / 15;
        myPos.y = myPos.y - (myPos.y - myTarY) / 15;
    }
    if (myPos.y - sheight / 2 < wtop) {
        myPos.y = wtop + sheight / 2;
    } else if (myPos.y + sheight / 2 > wbottom) {
        myPos.y = wbottom - sheight / 2;
    }
    if (myPos.x - swidth / 2 < wleft) {
        myPos.x = wleft + swidth / 2;
    } else if (myPos.x + swidth / 2 > wright) {
        myPos.x = wright - swidth / 2;
    }
    VisPos.x = wx - (wx - myPos.x) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    VisPos.y = wy - (wy - myPos.y) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _x = VisPos.x;
    _y = VisPos.y;
    _width = swidth * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _height = sheight * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    mySpeed.x = myPos.x - oldPos.x;
    mySpeed.y = myPos.y - oldPos.y;
    oldPos.x = myPos.x;
    oldPos.y = myPos.y;
    _parent.world.enemyPosX = myPos.x;
    _parent.world.enemyPosY = myPos.y;
    _parent.world.enemySpeedX = mySpeed.x;
    _parent.world.enemySpeedY = mySpeed.y;
}

// -----------------------------------------------------------------------------
// Sprite 75 Internal Timeline (Hit-zone flash animations: N, UR, UL, BL, BR, C)
// -----------------------------------------------------------------------------
// Frame 9  (label "N"  @ Frame 1):  stop();
// Frame 19 (label "UR" @ Frame 10): gotoAndPlay(1); // label: "N"
// Frame 29 (label "UL" @ Frame 20): gotoAndPlay(1); // label: "N"
// Frame 39 (label "BL" @ Frame 30): gotoAndPlay(1); // label: "N"
// Frame 49 (label "BR" @ Frame 40): gotoAndPlay(1); // label: "N"
// Frame 59 (label "C"  @ Frame 50): gotoAndPlay(1); // label: "N"
