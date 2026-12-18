// Runs before first paint: marks JS as available and picks up the page transition
// started on the previous page. Kept as a file (not inline) so the site can use a
// strict Content Security Policy.
document.documentElement.classList.add('js');
try {
  var t = sessionStorage.getItem('twax-pt');
  if (t && /^[a-z]+$/.test(t) && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('pt-in-' + t);
} catch (e) {}
