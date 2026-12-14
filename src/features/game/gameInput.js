import { nearestZoomLevel, nextViewLevel, pinchZoom, ZOOM_LEVELS } from "./zoom.js";
class GameKeysHandler {
    constructor(playerKeys, room, chatInput) {
        this.keyState = room.getKeyState?.() ?? 0;
        this.room = room;
        this.keys = new Map();
        this.setKeys(playerKeys);
        this.chatInput = chatInput;

        const keyValue = (key) => {
            switch (this.keys.get(key)) {
                case "Down": return 2;
                case "Kick": return 16;
                case "Left": return 4;
                case "Right": return 8;
                case "Up": return 1;
                default: return 0;
            }
        };

        // Keys held on the on-screen controls; sent together with the keyboard's.
        this.touchBits = 0;
        this.sentState = this.keyState;
        this.queueKeyState = (nextKeyState) => {
            this.keyState = nextKeyState;
            const state = nextKeyState | this.touchBits;
            if (state === this.sentState && !this.room._hasPendingKeyState) return;
            this.sentState = state;
            this.room._queuePendingKeyState?.(state);
        };
        this.setTouchBits = (bits) => {
            this.touchBits = bits;
            this.queueKeyState(this.keyState);
        };

        this.pressKey = (key) => {
            const value = keyValue(key);
            if (!value) return false;
            if (document.activeElement == chatInput) return;
            this.queueKeyState(this.keyState | value);
            return true;
        };

        this.releaseKey = (key) => {
            const value = keyValue(key);
            if (!value) return;
            this.queueKeyState(this.keyState & ~value);
        };

        this.reset = () => {
            if (this.keyState === 0) return;
            this.queueKeyState(0);
        };
        this.keyValue = keyValue;
    }
    setKeys(playerKeys) {
        this.keys.clear();
        Object.entries(playerKeys).forEach(([action, keyList]) => {
            keyList.forEach((key) => {
                this.keys.set(key, action.charAt(0).toUpperCase() + action.slice(1));
            });
        });
    }
};

export default function setGameInputs(room, roomView, chatApi, keys, canvas, chatInput, setPlayerField, getPlayerField, rendererObj) {
    room._pendingKeyState = room.getKeyState?.() ?? 0;
    room._hasPendingKeyState = false;
    room._queuePendingKeyState = (state) => {
        room._pendingKeyState = state;
        room._hasPendingKeyState = true;
        // Send the input right away instead of waiting for the next render tick: with a
        // frame cap (e.g. 80 FPS) waiting added up to one full frame of input lag. The next
        // frame extrapolates from the updated state anyway, so visuals stay consistent.
        room._flushPendingKeyState();
        if (getPlayerField("renderer")?.immediateRender) {
            room.renderer?.requestImmediateRender?.();
        }
    };
    room._flushPendingKeyState = () => {
        if (!room._hasPendingKeyState) return false;
        room.setKeyState(room._pendingKeyState, true);
        room._hasPendingKeyState = false;
        return true;
    };

    // Sets the camera zoom (around the center of the screen) and remembers it.
    const applyZoom = (zoom) => {
        const zoomCoeff = room.renderer.setZoom(canvas.width / 2, canvas.height / 2, zoom);
        const playerRenderer = getPlayerField("renderer");
        setPlayerField("renderer", { ...playerRenderer, zoomCoeff });
        return zoomCoeff;
    };

    // Pinch with two fingers on the field to zoom; on release it settles on the nearest 1-7 level.
    const touches = new Map();
    let pinch = null;
    const touchDistance = () => {
        const [a, b] = [...touches.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const handlePinchDown = (e) => {
        if (e.pointerType !== "touch") return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) pinch = { startDistance: touchDistance(), startZoom: room.renderer.zoomCoeff };
    };
    const handlePinchMove = (e) => {
        const touch = touches.get(e.pointerId);
        if (!touch) return;
        touch.x = e.clientX;
        touch.y = e.clientY;
        if (pinch && touches.size === 2) {
            room.renderer.setZoom(canvas.width / 2, canvas.height / 2, pinchZoom(pinch.startZoom, pinch.startDistance, touchDistance()));
        }
    };
    const handlePinchEnd = (e) => {
        if (!touches.delete(e.pointerId)) return;
        if (pinch && touches.size < 2) {
            pinch = null;
            applyZoom(ZOOM_LEVELS[nearestZoomLevel(room.renderer.zoomCoeff)]);
        }
    };

    let gameKeysHandler = new GameKeysHandler(keys, room, chatInput);

    const isImeBusy = () => {
        if (!chatInput) return false;
        if (chatInput._imeBusy) return true;
        const lastCommit = chatInput._imeCommitAt;
        return typeof lastCommit === "number" && performance.now() - lastCommit < 50;
    };

    const handleKeyDown = (e) => {
        if (e.repeat) return;
        room._lastInputTime = performance.now();
        if (gameKeysHandler.pressKey(e.code)) return;
        switch (e.code) {
            case 'KeyP':
                if (document.activeElement == chatInput) return;
                room.pauseGame();
                break;
            case 'Tab':
            case 'Enter':
            case 'NumpadEnter':
                if (document.activeElement === chatInput && isImeBusy()) break;
                chatApi.focusOnChat();
                e.preventDefault();
                break;
            case 'Escape':
                if (document.activeElement !== chatInput) roomView();
                else if (isImeBusy()) break;
                canvas.focus();
                break;
            case "Digit1":
            case "Digit2":
            case "Digit3":
            case "Digit4":
            case "Digit5":
            case "Digit6":
            case "Digit7":
                if (document.activeElement == chatInput) return;
                applyZoom(ZOOM_LEVELS[Number(e.code.at(-1))]);
                break;
        }
    };

    const handleKeyUp = (e) => {
        room._lastInputTime = performance.now();
        gameKeysHandler.releaseKey(e.code);
    };

    const handleMouseDown = (e) => {
        room._lastInputTime = performance.now();
        if (document.activeElement === chatInput) return;
        gameKeysHandler.pressKey(`Mouse${e.button}`);
    };

    const handleMouseUp = (e) => {
        room._lastInputTime = performance.now();
        gameKeysHandler.releaseKey(`Mouse${e.button}`);
    };

    const handleContextMenu = (e) => {
        e.preventDefault();
    };

    const handleBlur = () => {
        gameKeysHandler.reset();
    };

    const handleWheel = (event) => {
        const zoomCoeff = rendererObj.onWheel(event);
        const playerRenderer = getPlayerField("renderer")
        setPlayerField("renderer", { ...playerRenderer, "zoomCoeff": zoomCoeff });
        canvas.focus();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mouseup", handleMouseUp);
    canvas.addEventListener("contextmenu", handleContextMenu);
    canvas.addEventListener("blur", handleBlur);
    canvas.addEventListener("wheel", handleWheel);
    canvas.addEventListener("pointerdown", handlePinchDown);
    window.addEventListener("pointermove", handlePinchMove);
    window.addEventListener("pointerup", handlePinchEnd);
    window.addEventListener("pointercancel", handlePinchEnd);
    if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        setTimeout(()=>canvas.focus());
    }
    return {
        kill: () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("mousedown", handleMouseDown);
            window.removeEventListener("mouseup", handleMouseUp);
            canvas.removeEventListener("contextmenu", handleContextMenu);
            canvas.removeEventListener("blur", handleBlur);
            canvas.removeEventListener("wheel", handleWheel);
            canvas.removeEventListener("pointerdown", handlePinchDown);
            window.removeEventListener("pointermove", handlePinchMove);
            window.removeEventListener("pointerup", handlePinchEnd);
            window.removeEventListener("pointercancel", handlePinchEnd);
            gameKeysHandler.reset();
            room._flushPendingKeyState?.();
            delete room._pendingKeyState;
            delete room._hasPendingKeyState;
            delete room._queuePendingKeyState;
            delete room._flushPendingKeyState;
            gameKeysHandler = null;
        },
        setKeys: (newKeys) => gameKeysHandler.setKeys(newKeys),
        setTouchBits: (bits) => gameKeysHandler?.setTouchBits(bits),
        // Two-view button: switches between zoom levels viewA and viewB.
        toggleView: (viewA, viewB) => applyZoom(ZOOM_LEVELS[nextViewLevel(room.renderer.zoomCoeff, viewA, viewB)]),
    };
}
