// Curveball.swf — Ball MovieClip (Sprite 80, placed on Main Frame 92, depth 20)
// Handles 3D ball physics, Magnus-style curve spin, wall bounces, paddle hitTest,
// hit-zone detection, scoring/bonuses, arctangent 3D projection, and serving.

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
    curveAmount = _parent.world.curveAmount;
    curveDecay = 1.004;
    myPos = new Object();
    myPos.x = wx;
    myPos.y = wy;
    myPos.z = 0;
    myCurve = new Object();
    myCurve.x = 0;
    myCurve.y = 0;
    VisPos = new Object();
    VisPos.x = myPos.x;
    VisPos.y = myPos.y;
    mySpeed = new Object();
    mySpeed.x = 0;
    mySpeed.y = 0;
    mySpeed.z = 0;
    m = 100;
    f = 0.8;
    swidth = _width;
    _x = myPos.x;
    _y = myPos.y;
    varA = 31.066017;
    _height = _width = swidth * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
    growshrink = 0;
}

onClipEvent (enterFrame) {
    if (ballStop != 1) {
        pSpeedX = _parent.world.paddleSpeedX;
        pSpeedY = _parent.world.paddleSpeedY;
        pPosX = _parent.world.paddlePosX;
        pPosY = _parent.world.paddlePosY;
        eSpeedX = _parent.world.enemySpeedX;
        eSpeedY = _parent.world.enemySpeedY;
        ePosX = _parent.world.enemyPosX;
        ePosY = _parent.world.enemyPosY;
        mySpeed.x = mySpeed.x + myCurve.x;
        mySpeed.y = mySpeed.y + myCurve.y;
        myPos.z = myPos.z + mySpeed.z;
        myPos.x = myPos.x + mySpeed.x;
        myPos.y = myPos.y - mySpeed.y;
        if (myCurve.x != 0) {
            myCurve.x = myCurve.x / curveDecay;
        }
        if (myCurve.y != 0) {
            myCurve.y = myCurve.y / curveDecay;
        }
        radius = swidth / 2;
        if (myPos.y - radius < wtop) {
            myPos.y = wtop + radius;
            myCurve.y = myCurve.y / ((curveDecay - 1) * 50 + 1);
            mySpeed.y = -mySpeed.y;
            _parent.wallBounce2.start(0, 1);
        } else if (myPos.y + radius > wbottom) {
            myPos.y = wbottom - radius;
            myCurve.y = myCurve.y / ((curveDecay - 1) * 50 + 1);
            mySpeed.y = -mySpeed.y;
            _parent.wallBounce2.start(0, 1);
        }
        if (myPos.x - radius < wleft) {
            myPos.x = wleft + radius;
            myCurve.x = myCurve.x / ((curveDecay - 1) * 50 + 1);
            mySpeed.x = -mySpeed.x;
            _parent.wallBounce1.start(0, 1);
        } else if (myPos.x + radius > wright) {
            myPos.x = wright - radius;
            myCurve.x = myCurve.x / ((curveDecay - 1) * 50 + 1);
            mySpeed.x = -mySpeed.x;
            _parent.wallBounce1.start(0, 1);
        }
        if (myPos.z > wdepth) {
            if (hitTest(_parent.enemyPaddle)) {
                if (myPos.x > ePosX + 7) {
                    if (myPos.y < ePosY) {
                        tellTarget (_parent.enemyPaddle) {
                            gotoAndPlay("UR");
                        }
                    } else if (myPos.y >= ePosY) {
                        tellTarget (_parent.enemyPaddle) {
                            gotoAndPlay("BR");
                        }
                    }
                } else if (myPos.x < ePosX - 7) {
                    if (myPos.y < ePosY) {
                        tellTarget (_parent.enemyPaddle) {
                            gotoAndPlay("UL");
                        }
                    } else if (myPos.y >= ePosY) {
                        tellTarget (_parent.enemyPaddle) {
                            gotoAndPlay("BL");
                        }
                    }
                } else if (myPos.x <= ePosX + 7) {
                    if (myPos.y <= ePosY + 5) {
                        if (myPos.y >= ePosY - 5) {
                            tellTarget (_parent.enemyPaddle) {
                                gotoAndPlay("C");
                            }
                        } else if (myPos.x >= ePosX) {
                            tellTarget (_parent.enemyPaddle) {
                                gotoAndPlay("UR");
                            }
                        } else {
                            tellTarget (_parent.enemyPaddle) {
                                gotoAndPlay("UL");
                            }
                        }
                    } else if (myPos.x >= ePosX) {
                        tellTarget (_parent.enemyPaddle) {
                            gotoAndPlay("BR");
                        }
                    } else {
                        tellTarget (_parent.enemyPaddle) {
                            gotoAndPlay("BL");
                        }
                    }
                }
                myPos.z = wdepth;
                myCurve.x = eSpeedX / curveAmount;
                myCurve.y = -eSpeedY / curveAmount;
                mySpeed.z = -mySpeed.z;
                _parent.ePaddleBounce.start(0, 1);
            } else {
                mySpeed.x = 0;
                mySpeed.y = 0;
                mySpeed.z = 0;
                myCurve.x = 0;
                myCurve.y = 0;
                play();
                _parent.world.enemyLives = _parent.world.enemyLives - 1;
                tellTarget (_parent.enemyLives) {
                    gotoAndPlay("L" + _parent.world.enemyLives);
                }
                _parent.missSound.start(0, 1);
                ballStop = 1;
            }
        } else if (myPos.z < 0) {
            if (hitTest(_parent.userPaddle)) {
                if (myPos.x > pPosX + 7) {
                    if (myPos.y < pPosY) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("UR");
                        }
                    } else if (myPos.y >= pPosY) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("BR");
                        }
                    }
                } else if (myPos.x < pPosX - 7) {
                    if (myPos.y < pPosY) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("UL");
                        }
                    } else if (myPos.y >= pPosY) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("BL");
                        }
                    }
                } else if (myPos.x <= pPosX + 7) {
                    if (myPos.y <= pPosY + 5) {
                        if (myPos.y >= pPosY - 5) {
                            tellTarget (_parent.userPaddle) {
                                gotoAndPlay("C");
                            }
                            _parent.world.score = _parent.world.score + _parent.world.accuracyBonus;
                            _parent.world.accuracyBonus = _parent.world.accuracyBonus - _parent.world.accuracyDegrade;
                            if (_parent.world.accuracyBonus < 0) {
                                _parent.world.accuracyBonus = 0;
                            }
                            tellTarget (_parent.bonus) {
                                bonus = "Accuracy Bonus!";
                                gotoAndPlay("bonus");
                            }
                        } else if (myPos.x >= pPosX) {
                            tellTarget (_parent.userPaddle) {
                                gotoAndPlay("UR");
                            }
                        } else {
                            tellTarget (_parent.userPaddle) {
                                gotoAndPlay("UL");
                            }
                        }
                    } else if (myPos.x >= pPosX) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("BR");
                        }
                    } else {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("BL");
                        }
                    }
                }
                myPos.z = 0;
                myCurve.x = -pSpeedX / curveAmount;
                myCurve.y = pSpeedY / curveAmount;
                mySpeed.z = -mySpeed.z;
                _parent.world.score = _parent.world.score + _parent.world.hitScore;
                _parent.world.hitScore = _parent.world.hitScore - _parent.world.hitDegrade;
                if (_parent.world.hitScore < 0) {
                    _parent.world.hitScore = 0;
                }
                if (Math.abs(myCurve.x) > 0.1) {
                    if (Math.abs(myCurve.y) > 0.1) {
                        _parent.world.score = _parent.world.score + _parent.world.superCurveBonus;
                        _parent.world.superCurveBonus = _parent.world.superCurveBonus - _parent.world.superCurveDegrade;
                        if (_parent.world.superCurveBonus < 0) {
                            _parent.world.superCurveBonus = 0;
                        }
                        tellTarget (_parent.bonus) {
                            bonus = "Super Curve Bonus!";
                            gotoAndPlay("bonus");
                        }
                    } else {
                        _parent.world.score = _parent.world.score + _parent.world.curveBonus;
                        _parent.world.curveBonus = _parent.world.curveBonus - _parent.world.curveDegrade;
                        if (_parent.world.curveBonus < 0) {
                            _parent.world.curveBonus = 0;
                        }
                        tellTarget (_parent.bonus) {
                            bonus = "Curve Bonus!";
                            gotoAndPlay("bonus");
                        }
                    }
                } else if (Math.abs(myCurve.y) > 0.05) {
                    _parent.world.score = _parent.world.score + _parent.world.curveBonus;
                    _parent.world.curveBonus = _parent.world.curveBonus - _parent.world.curveDegrade;
                    if (_parent.world.curveBonus < 0) {
                        _parent.world.curveBonus = 0;
                    }
                    tellTarget (_parent.bonus) {
                        bonus = "Curve Bonus!";
                        gotoAndPlay("bonus");
                    }
                } else if (Math.abs(myCurve.x) > 0.05) {
                    _parent.world.score = _parent.world.score + _parent.world.curveBonus;
                    _parent.world.curveBonus = _parent.world.curveBonus - _parent.world.curveDegrade;
                    if (_parent.world.curveBonus < 0) {
                        _parent.world.curveBonus = 0;
                    }
                    tellTarget (_parent.bonus) {
                        bonus = "Curve Bonus!";
                        gotoAndPlay("bonus");
                    }
                }
                _parent.score = _parent.world.score;
                _parent.pPaddleBounce.start(0, 1);
            } else {
                mySpeed.x = 0;
                mySpeed.y = 0;
                mySpeed.z = 0;
                myCurve.x = 0;
                myCurve.y = 0;
                play();
                _parent.world.playerLives = _parent.world.playerLives - 1;
                tellTarget (_parent.playerLives) {
                    gotoAndPlay("L" + _parent.world.playerLives);
                }
                _parent.world.hitScore = 100;
                _parent.world.curveBonus = 50;
                _parent.world.superCurveBonus = 150;
                _parent.world.accuracyBonus = 100;
                ballStop = 1;
                _parent.missSound.start(0, 1);
            }
        }
        VisPos.x = wx - (wx - myPos.x) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
        VisPos.y = wy - (wy - myPos.y) * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
        _x = VisPos.x;
        _y = VisPos.y;
        _height = _width = swidth * ((90 - Math.atan(myPos.z / varA) * 180 / Math.PI) / 90);
        _parent.ballPosX = myPos.x;
        _parent.ballPosY = myPos.y;
        _parent.ballPosZ = myPos.z;
        _parent.ballDirX = mySpeed.x;
        _parent.ballDirY = mySpeed.y;
        _parent.ballDirZ = mySpeed.z;
        if (mySpeed.z != 0 && _parent.world.bonusDisplay > 0) {
            _parent.world.bonus = _parent.world.bonus - 1;
        }
        if (_parent.world.bonus < 0) {
            _parent.world.bonus = 10;
            _parent.world.bonusDisplay = _parent.world.bonusDisplay - 25;
            _parent.bonusScore = _parent.world.bonusDisplay;
        }
    }
}

onClipEvent (mouseDown) {
    if (mySpeed.z == 0) {
        if (hitTest(_parent.userPaddle)) {
            if (myPos.x > pPosX + 7) {
                if (myPos.y < pPosY) {
                    tellTarget (_parent.userPaddle) {
                        gotoAndPlay("UR");
                    }
                } else if (myPos.y >= pPosY) {
                    tellTarget (_parent.userPaddle) {
                        gotoAndPlay("BR");
                    }
                }
            } else if (myPos.x < pPosX - 7) {
                if (myPos.y < pPosY) {
                    tellTarget (_parent.userPaddle) {
                        gotoAndPlay("UL");
                    }
                } else if (myPos.y >= pPosY) {
                    tellTarget (_parent.userPaddle) {
                        gotoAndPlay("BL");
                    }
                }
            } else if (myPos.x <= pPosX + 7) {
                if (myPos.y <= pPosY + 5) {
                    if (myPos.y >= pPosY - 5) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("C");
                        }
                        _parent.world.score = _parent.world.score + _parent.world.accuracyBonus;
                        _parent.world.accuracyBonus = _parent.world.accuracyBonus - _parent.world.accuracyDegrade;
                        if (_parent.world.accuracyBonus < 0) {
                            _parent.world.accuracyBonus = 0;
                        }
                        tellTarget (_parent.bonus) {
                            bonus = "Accuracy Bonus!";
                            gotoAndPlay("bonus");
                        }
                    } else if (myPos.x >= pPosX) {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("UR");
                        }
                    } else {
                        tellTarget (_parent.userPaddle) {
                            gotoAndPlay("UL");
                        }
                    }
                } else if (myPos.x >= pPosX) {
                    tellTarget (_parent.userPaddle) {
                        gotoAndPlay("BR");
                    }
                } else {
                    tellTarget (_parent.userPaddle) {
                        gotoAndPlay("BL");
                    }
                }
            }
            mySpeed.z = speed;
            myCurve.x = -pSpeedX / curveAmount;
            myCurve.y = pSpeedY / curveAmount;
            if (Math.abs(myCurve.x) < 0.01) {
                if (pPosX < wx) {
                    myCurve.x = 0.01;
                } else {
                    myCurve.x = -0.01;
                }
            }
            if (Math.abs(myCurve.y) < 0.01) {
                if (pPosY > wy) {
                    myCurve.y = 0.01;
                } else {
                    myCurve.y = -0.01;
                }
            }
            if (Math.abs(myCurve.x) > 0.1) {
                if (Math.abs(myCurve.y) > 0.1) {
                    _parent.world.score = _parent.world.score + _parent.world.superCurveBonus;
                    _parent.world.superCurveBonus = _parent.world.superCurveBonus - _parent.world.superCurveDegrade;
                    if (_parent.world.superCurveBonus < 0) {
                        _parent.world.superCurveBonus = 0;
                    }
                    tellTarget (_parent.bonus) {
                        bonus = "Super Curve Bonus!";
                        gotoAndPlay("bonus");
                    }
                } else {
                    _parent.world.score = _parent.world.score + _parent.world.curveBonus;
                    _parent.world.curveBonus = _parent.world.curveBonus - _parent.world.curveDegrade;
                    if (_parent.world.curveBonus < 0) {
                        _parent.world.curveBonus = 0;
                    }
                    tellTarget (_parent.bonus) {
                        bonus = "Curve Bonus!";
                        gotoAndPlay("bonus");
                    }
                }
            } else if (Math.abs(myCurve.y) > 0.05) {
                _parent.world.score = _parent.world.score + _parent.world.curveBonus;
                _parent.world.curveBonus = _parent.world.curveBonus - _parent.world.curveDegrade;
                if (_parent.world.curveBonus < 0) {
                    _parent.world.curveBonus = 0;
                }
                tellTarget (_parent.bonus) {
                    bonus = "Curve Bonus!";
                    gotoAndPlay("bonus");
                }
            } else if (Math.abs(myCurve.x) > 0.05) {
                _parent.world.score = _parent.world.score + _parent.world.curveBonus;
                _parent.world.curveBonus = _parent.world.curveBonus - _parent.world.curveDegrade;
                if (_parent.world.curveBonus < 0) {
                    _parent.world.curveBonus = 0;
                }
                tellTarget (_parent.bonus) {
                    bonus = "Curve Bonus!";
                    gotoAndPlay("bonus");
                }
            }
            _parent.score = _parent.world.score;
            _parent.pPaddleBounce.start(0, 1);
        }
    }
}

// -----------------------------------------------------------------------------
// Sprite 80 Internal Timeline — Frame 1 (Normal ball state)
// -----------------------------------------------------------------------------
stop();

// -----------------------------------------------------------------------------
// Sprite 80 Internal Timeline — Frame 20 (End of miss-flash animation)
// Advances level, ends game, or starts next serve.
// -----------------------------------------------------------------------------
if (_parent.world.enemyLives < 1) {
    tellTarget (_parent) {
        world.level = world.level + 1;
        level = "Level " + world.level;
        levelNumber = world.level;
        world.enemyLives = 3;
        world.score = world.score + world.bonusDisplay;
        score = world.score;
        gotoAndPlay("Level");
    }
} else if (_parent.world.playerLives < 1) {
    tellTarget (_parent) {
        bonusScore = "";
        bonusWord = "";
        gotoAndPlay("GameOver");
    }
} else {
    tellTarget (_parent) {
        gotoAndPlay("Serve");
    }
}
