// Curveball.swf — Player Paddle ('userPaddle', Sprite 59, placed on Main Frame 45, depth 43)
// Smoothly tracks the mouse cursor, clamps to court bounds, and publishes paddle
// position & velocity to _parent.world for spin calculation.

onClipEvent (load) {
    lagFactor = _parent.world.lagFactor;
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
    _root._xmouse = wx;
    _root._ymouse = wy;
    myPos.z = 0;
    oldPos = new Object();
    oldPos.x = myPos.x;
    oldPos.y = myPos.y;
    mySpeed = new Object();
    mySpeed.x = 0;
    mySpeed.y = 0;
    m = 100;
    f = 0.8;
    swidth = _width;
    sheight = _height;
    _x = myPos.x;
    _y = myPos.y;
}

onClipEvent (enterFrame) {
    myTarX = _root._xmouse;
    myTarY = _root._ymouse;
    myPos.x = myPos.x - (myPos.x - myTarX) / 1.5;
    myPos.y = myPos.y - (myPos.y - myTarY) / 1.5;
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
    _x = myPos.x;
    _y = myPos.y;
    mySpeed.x = myPos.x - oldPos.x;
    mySpeed.y = myPos.y - oldPos.y;
    oldPos.x = myPos.x;
    oldPos.y = myPos.y;
    _parent.world.paddlePosX = myPos.x;
    _parent.world.paddlePosY = myPos.y;
    _parent.world.paddleSpeedX = mySpeed.x;
    _parent.world.paddleSpeedY = mySpeed.y;
}

// -----------------------------------------------------------------------------
// Sprite 59 Internal Timeline (Hit-zone flash animations: N, UR, UL, BL, BR, C)
// -----------------------------------------------------------------------------
// Frame 9  (label "N"  @ Frame 1):  stop();
// Frame 19 (label "UR" @ Frame 10): gotoAndPlay(1); // label: "N"
// Frame 29 (label "UL" @ Frame 20): gotoAndPlay(1); // label: "N"
// Frame 39 (label "BL" @ Frame 30): gotoAndPlay(1); // label: "N"
// Frame 49 (label "BR" @ Frame 40): gotoAndPlay(1); // label: "N"
// Frame 59 (label "C"  @ Frame 50): gotoAndPlay(1); // label: "N"
