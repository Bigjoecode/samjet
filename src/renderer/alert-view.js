// Draws an alert banner over a slide: a notice or an urgent message, at the top
// or bottom, still or scrolling. Shared by every output and the operator monitor.
//
// alert = { id, text, style: 'notice' | 'urgent', position: 'top' | 'bottom', scroll, until }

export function renderAlert(layer, alert, now = Date.now()) {
  let bar = layer.querySelector('.alert-bar');
  const active = alert && alert.text && (!alert.until || now < alert.until);
  if (!active) {
    bar?.classList.add('alert-hidden');
    return false;
  }
  if (!bar || bar.dataset.id !== String(alert.id)) {
    bar?.remove();
    bar = document.createElement('div');
    bar.className = 'alert-bar alert-hidden';
    bar.dataset.id = alert.id;
    const text = document.createElement('div');
    text.className = 'alert-text';
    // A scrolling alert repeats its text so the loop has no gap.
    const span = (t) => Object.assign(document.createElement('span'), { textContent: t });
    text.append(span(alert.text));
    if (alert.scroll) text.append(span(alert.text));
    bar.append(text);
    layer.append(bar);
    bar.getBoundingClientRect();
  }
  bar.className = `alert-bar alert-${alert.style === 'urgent' ? 'urgent' : 'notice'} alert-${alert.position === 'top' ? 'top' : 'bottom'}${alert.scroll ? ' alert-scroll' : ''}`;
  return true;
}
