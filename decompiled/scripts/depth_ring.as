// Curveball.swf — Tunnel Depth Indicator Ring (Sprite 77, placed on Main Frame 92, depth 11)
// Mirrors the ball's Z coordinate as a receding rectangular ring inside the 3D tunnel
// and fades alpha from 100 (z=0) to 25 (z=75).

onClipEvent (load) {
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
    speed = _parent.world.speed;
    myPos = new Object();
    myPos.x = wl;
    myPos.y = wt;
    myPos.z = 0;
    VisPos = new Object();
    VisPos.x = myPos.x;
    VisPos.y = myPos.y;
    mySpeed = new Object();
    mySpeed.x = speed;
    mySpeed.y = speed;
    mySpeed.z = speed;
    m = 100;
    f = 0.8;
    swidth = _width;
    sheight = _height;
    _x = myPos.x;
    _y = myPos.y;
    varA = 31.066017;
    _width = swidth * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _height = sheight * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    growshrink = 0;
}

onClipEvent (enterFrame) {
    myPos.z = _parent.ballPosZ;
    if (myPos.z < 0) {
        myPos.z = 0;
    }
    VisPos.x = wx - (wx - myPos.x) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    VisPos.y = wy - (wy - myPos.y) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _x = VisPos.x;
    _y = VisPos.y;
    _alpha = (myPos.z - 100) / -1;
    _width = swidth * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    _height = sheight * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
}
