// Speech bubble for the chat button: the icon font (fontello) has none.
// Sized and colored like a font icon (.svg-icon: 1em, current text color); the dots are holes.
export default function ChatIcon() {
  return (
    <svg className="svg-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z
           M7 9a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z
           M12 9a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z
           M17 9a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z"
      />
    </svg>
  );
}
