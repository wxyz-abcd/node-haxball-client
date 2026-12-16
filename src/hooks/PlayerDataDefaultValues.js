export default {
    name: null,
    authKey: null,
    geo: null,
    avatar: null,
    language: 'english',
    theme: 'classic',
    extrapolation: 0,
    chat: {
      alwaysHide: false,
      opacity: 0.8,
      height: 200,
      neverHide: true
    },
    cursor: {
      neverHide: true
    },
    sound: {
      chat: true,
      crowd: true,
      main: true,
      highlight: true,
      gain: 1,
    },
    renderer: {
      webGPU: true,
      discLineWidth: 4,
      generalLineWidth: 3,
      resolutionScale: 1,
      showTeamColors: true,
      showAvatars: true,
      showChatIndicators: true,
      showFPS: true,
      showInputLag: true,
      showNetGraph: true,
      targetFPS: 80,
      displayMode: 'windowed',
      resolution: 'native',
      zoomCoeff: 1.0,
      immediateRender: false,
      extrapolationCache: true,
      playerAvatarTexturePath: null
    },
    keys: {
      up: ["KeyW", "ArrowUp"],
      down: ["KeyS", "ArrowDown"],
      left: ["KeyA", "ArrowLeft"],
      right: ["KeyD", "ArrowRight"],
      kick: ["Space", "KeyX", "CtrlLeft"],
    },
    // On-screen controls (Android). movement: "joystick" (appears where the thumb lands),
    // "fixedJoystick" (stays in the bottom-left corner) or "dpad" (a fixed cross).
    // viewA/viewB: the two zoom levels (1-7, as the number keys) the "View" button switches between.
    // opacity: of all the on-screen controls, 10-100 (%).
    touch: {
      movement: "joystick",
      viewA: 1,
      viewB: 3,
      opacity: 100,
    },
    // Room list: column it is sorted by (name, players, pass, distance), direction, and the
    // distance filter in km (0 = no limit).
    roomList: {
      sortBy: "distance",
      descending: false,
      maxDistance: 0,
    },
    // Saved addon settings, by addon name:
    // plugins: { [name]: { enabled, vars: { [variable]: value } } }, libraries: { [name]: { vars } }
    addons: {
      plugins: {},
      libraries: {},
    },
    // The player's GitHub user, to publish new plugins from their fork of the catalog.
    githubUser: "",
}