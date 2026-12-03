// Shows the small hint under the wheel only when it changes, then fades it out, so the corner stays quiet.
// Change HOLD_MS to keep it up longer. Set it to 0 and remove the .gz-hint rules in theme.css to always show it.
const HOLD_MS = 2200;
const text = document.getElementById('wheelStatusText');
const pill = document.getElementById('wheelStatusPill');
if (text && pill) {
  let timer = 0;
  const show = () => {
    pill.classList.add('gz-show');
    clearTimeout(timer);
    timer = setTimeout(() => pill.classList.remove('gz-show'), HOLD_MS);
  };
  new MutationObserver(show).observe(text, { childList: true, characterData: true, subtree: true });
}
