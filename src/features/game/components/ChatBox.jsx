import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

const MIN_CHAT_HEIGHT = 33;
const MAX_CHAT_HEIGHT = 400;
const IME_COMMIT_GRACE_MS = 50;
// How far from the bottom (px) the log still counts as "at the bottom" and keeps following new rows.
const STICK_THRESHOLD_PX = 24;

export default React.memo(function ChatBox({
  session,
  onChatSubmit,
  chatInputRef,
  height,
  setPlayerField,
  roomRef,
  chat
}) {
  const [chatHeight, setChatHeight] = useState(height);
  const [isResizing, setIsResizing] = useState(false);
  const resizePointerRef = useRef(null);
  const chatContainerRef = useRef(null);
  const startYRef = useRef(0);
  const startHeightRef = useRef(0);
  const chatRef = useRef(chat);
  const setPlayerFieldRef = useRef(setPlayerField);
  const chatRows = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const logRef = useRef(null);
  // Whether the log follows new rows. Only the user scrolling up turns it off.
  const stickToBottomRef = useRef(true);
  const scrollToBottom = () => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  };
  const handleLogScroll = () => {
    const log = logRef.current;
    if (!log || log.clientHeight === 0) return;
    stickToBottomRef.current = log.scrollHeight - log.scrollTop - log.clientHeight <= STICK_THRESHOLD_PX;
  };
  // Stable React keys per row object. Index keys made React re-patch every row once the
  // log hit its 200-row cap (all indices shift by one per new message), causing jank in busy rooms.
  const rowKeysRef = useRef({ map: new WeakMap(), next: 0 });
  const rowKey = (row) => {
    const keys = rowKeysRef.current;
    let key = keys.map.get(row);
    if (key === undefined) {
      key = keys.next++;
      keys.map.set(row, key);
    }
    return key;
  };

  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionTrigger, setMentionTrigger] = useState("@");
  const mentionAtPosRef = useRef(-1);
  const mentionItemRefs = useRef([]);
  const isComposing = useRef(false);
  const lastCompositionEndAt = useRef(-Infinity);

  useEffect(() => {
    const input = chatInputRef.current;
    if (!input) return;

    const handleCompositionStart = () => {
      isComposing.current = true;
      input._imeBusy = true;
    };

    const handleCompositionEnd = () => {
      isComposing.current = false;
      lastCompositionEndAt.current = performance.now();
      input._imeBusy = false;
      input._imeCommitAt = lastCompositionEndAt.current;
    };

    input.addEventListener("compositionstart", handleCompositionStart);
    input.addEventListener("compositionend", handleCompositionEnd);

    return () => {
      input.removeEventListener("compositionstart", handleCompositionStart);
      input.removeEventListener("compositionend", handleCompositionEnd);
      delete input._imeBusy;
      delete input._imeCommitAt;
    };
  }, [chatInputRef]);

  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);

  // Before paint, so a new row never shows up below the visible area for a frame.
  useLayoutEffect(() => {
    if (stickToBottomRef.current) scrollToBottom();
  }, [chatRows]);

  // Resizing the chat (or the window) changes the visible height without a scroll event.
  useEffect(() => {
    const log = logRef.current;
    if (!log) return undefined;
    const observer = new ResizeObserver(() => {
      if (stickToBottomRef.current) scrollToBottom();
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setPlayerFieldRef.current = setPlayerField;
  }, [setPlayerField]);

  useEffect(() => {
    setChatHeight(height);
  }, [height]);

  useEffect(() => {
    if (!isResizing) return undefined;

    // Never taller than the screen (phones in landscape are ~400px high).
    const maxHeight = Math.max(MIN_CHAT_HEIGHT, Math.min(MAX_CHAT_HEIGHT, window.innerHeight - 60));
    const heightAt = (event) => Math.min(
      Math.max(startHeightRef.current + startYRef.current - event.clientY, MIN_CHAT_HEIGHT),
      maxHeight
    );
    let lastHeight = startHeightRef.current;

    const handlePointerMove = (event) => {
      if (event.pointerId !== resizePointerRef.current) return;
      lastHeight = heightAt(event);
      if (chatContainerRef.current) {
        chatContainerRef.current.style.height = `${lastHeight}px`;
      }
    };

    // pointercancel (the touch was taken over by the system) keeps the last height it reached.
    const handlePointerEnd = (event) => {
      if (event.pointerId !== resizePointerRef.current) return;
      const nextHeight = event.type === "pointerup" ? heightAt(event) : lastHeight;
      resizePointerRef.current = null;
      setChatHeight(nextHeight);
      setPlayerFieldRef.current("chat", { ...chatRef.current, height: nextHeight });
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing]);

  useEffect(() => {
    if (!mentionOpen) return;
    const el = mentionItemRefs.current[mentionIndex];
    if (el && el.scrollIntoView) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [mentionIndex, mentionOpen]);

  const closeMention = () => {
    if (!mentionOpen && mentionAtPosRef.current === -1) return;
    setMentionOpen(false);
    setMentionQuery("");
    setMentionIndex(0);
    mentionAtPosRef.current = -1;
  };

  const updateMentionState = (value, cursorPos) => {
    const textBeforeCursor = value.slice(0, cursorPos);
    const atIndex = textBeforeCursor.lastIndexOf("@");
    const hashIndex = textBeforeCursor.lastIndexOf("#");
    const triggerIndex = Math.max(atIndex, hashIndex);

    if (triggerIndex === -1) {
      if (mentionOpen) closeMention();
      return;
    }

    const trigger = textBeforeCursor[triggerIndex];
    const query = textBeforeCursor.slice(triggerIndex + 1);

    if (/\s/.test(query)) {
      if (mentionOpen) closeMention();
      return;
    }

    mentionAtPosRef.current = triggerIndex;
    setMentionTrigger(trigger);
    setMentionQuery(query);
    if (!mentionOpen) setMentionOpen(true);
    setMentionIndex(0);
  };

  const getFilteredPlayers = () => {
    const players = roomRef?.current?.players || [];
    const q = mentionQuery.toLowerCase();

    if (mentionTrigger === "#") {
      return players.filter((p) => p && (p.id != null && String(p.id).toLowerCase().startsWith(q)) || p.name && p.name.toLowerCase().startsWith(q));
    }

    return players.filter((p) => p && p.name && p.name.toLowerCase().startsWith(q));
  };

  const selectMention = (selectedPlayer) => {
    if (!selectedPlayer || !chatInputRef.current) return;

    const atPos = mentionAtPosRef.current;
    if (atPos === -1) return;

    const currentVal = chatInputRef.current.value;
    const before = currentVal.slice(0, atPos);
    const after = currentVal.slice(atPos + 1 + mentionQuery.length);

    let insertion = '';
    if (mentionTrigger === "#") {
      insertion = `#${selectedPlayer.id} `;
    } else {
      insertion = `@${selectedPlayer.name.replaceAll(' ', '_')} `;
    }

    const newValue = `${before}${insertion}${after}`;
    const newCursorPos = before.length + insertion.length;

    chatInputRef.current.value = newValue;
    closeMention();

    setTimeout(() => {
      if (chatInputRef.current) {
        chatInputRef.current.focus();
        chatInputRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  };

  const handleInputChange = (e) => {
    updateMentionState(e.target.value, e.target.selectionStart);
  };

  const inputKeyDown = (e) => {
    if (
      e.key === "Process" ||
      e.nativeEvent?.keyCode === 229 ||
      e.nativeEvent?.isComposing === true ||
      isComposing.current ||
      ((e.code === "Enter" || e.code === "NumpadEnter") &&
        performance.now() - lastCompositionEndAt.current < IME_COMMIT_GRACE_MS)
    ) {
      return;
    }

    if (mentionOpen) {
      const filteredPlayers = getFilteredPlayers();

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filteredPlayers.length > 0) {
          setMentionIndex((i) => (i + 1) % filteredPlayers.length);
        }
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filteredPlayers.length > 0) {
          setMentionIndex((i) => (i - 1 + filteredPlayers.length) % filteredPlayers.length);
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        closeMention();
        return;
      }

      if (e.code === "Tab" || e.code === "Enter" || e.code === "NumpadEnter") {
        e.preventDefault();
        if (filteredPlayers.length > 0) {
          selectMention(filteredPlayers[mentionIndex]);
        } else {
          closeMention();
        }
        return;
      }
    }

    // Android keyboards often leave e.code empty, so e.key is checked too.
    if (e.code === "Enter" || e.code === "NumpadEnter" || e.key === "Enter") {
      e.preventDefault();
      const value = chatInputRef.current ? chatInputRef.current.value : "";
      onChatSubmit(value);
      // Sending a message always brings the log back to the newest rows.
      stickToBottomRef.current = true;
      scrollToBottom();
      if (chatInputRef.current) chatInputRef.current.value = "";
      closeMention();
    }
  };

  const resizeStart = (event) => {
    event.preventDefault();
    event.stopPropagation();

    // Start from the height on screen, which a max-height may have made smaller than the saved one.
    const currentHeight = chatContainerRef.current?.getBoundingClientRect().height
      || (typeof chatHeight === "number" ? chatHeight : parseInt(chatHeight, 10) || MIN_CHAT_HEIGHT);

    // Keep receiving the pointer while the finger/mouse moves outside the handle.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    resizePointerRef.current = event.pointerId;
    startYRef.current = event.clientY;
    startHeightRef.current = currentHeight;
    setIsResizing(true);
    document.body.style.cursor = "n-resize";
    document.body.style.userSelect = "none";
  };

  const filteredPlayers = mentionOpen ? getFilteredPlayers() : [];
  const showMentionBox = mentionOpen && filteredPlayers.length > 0;
  mentionItemRefs.current = [];

  return (
    <div ref={chatContainerRef} className={`chatbox-view${isResizing ? " dragging" : ""}`} style={{ height: `${chatHeight}px` }}>
      <div tabIndex={-1} className="chatbox-view-contents">
        <div className="autocompletebox" data-hook="autocompletebox" hidden={!showMentionBox}>
          {filteredPlayers.map((p, idx) => (
            <div
              key={p.name}
              ref={(el) => { mentionItemRefs.current[idx] = el; }}
              data-hook="autocomplete-item"
              className={`autocomplete-item${idx === mentionIndex ? " selected" : ""}`}
              onMouseDown={(ev) => ev.preventDefault()}
              onMouseEnter={() => setMentionIndex(idx)}
              onClick={() => selectMention(p)}
            >
              {mentionTrigger === "#" ? `(${p.id}) ${p.name}` : p.name}
            </div>
          ))}
        </div>
        <div data-hook="drag" className="drag" onPointerDown={resizeStart}></div>
        <div data-hook="log" className="log subtle-thin-scrollbar" ref={logRef} onScroll={handleLogScroll}>
          <div className="log-contents">
            {chatRows.map((row) => {
              const { type, className, content, color, font } = row;
              let e = {};
              if (type == 0 && className != null) e.className = className;
              else if (type == 1) {
                e.className = "announcement";
                if (color >= 0)
                  e.style = {
                    ...(e.style || {}),
                    color: window.API.Utils.numberToColor(color),
                  };
                switch (font) {
                  case 1:
                    e.style = { ...(e.style || {}), fontWeight: "bold" };
                    break;
                  case 2:
                    e.style = { ...(e.style || {}), fontStyle: "italic" };
                    break;
                  case 3:
                    e.style = { ...(e.style || {}), fontSize: "12px" };
                    break;
                  case 4:
                    e.style = {
                      ...(e.style || {}),
                      fontWeight: "bold",
                      fontSize: "12px",
                    };
                    break;
                  case 5:
                    e.style = {
                      ...(e.style || {}),
                      fontStyle: "italic",
                      fontSize: "12px",
                    };
                    break;
                }
              }
              return (
                <p key={rowKey(row)} className={e.className} style={e.style}>
                  {content}
                </p>
              );
            })}
          </div>
        </div>
        <div className="input">
          <input
            ref={chatInputRef}
            onChange={handleInputChange}
            onKeyDown={inputKeyDown}
            data-hook="input"
            type="text"
            maxLength={140}
            onFocus={()=>roomRef.current.setChatIndicatorActive(true)}
            onBlur={()=>roomRef.current.setChatIndicatorActive(false)}
          />
        </div>
      </div>
    </div>
  );
});
