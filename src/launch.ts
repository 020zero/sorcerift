import './phone-landscape.css';

const agent = navigator.userAgent;
const mobileHint = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData
  ?.mobile;
const phone = mobileHint === true || /iPhone|iPod|Android.*Mobile/i.test(agent);
if (import.meta.env.MODE === 'staging') document.title = '[TEST] ' + document.title;

if (phone && window === window.top) {
  document.documentElement.classList.add('phone-landscape');
  const frame = document.createElement('iframe');
  frame.title = 'SORCERIFT game';
  frame.dataset.phoneGame = '';
  frame.src = location.href;
  frame.allowFullscreen = true;
  document.getElementById('root')!.replaceChildren(frame);
} else {
  void import('./main');
}
