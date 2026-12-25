document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('form[data-confirm]').forEach(f => f.addEventListener('submit', e => { if (!confirm(f.dataset.confirm)) e.preventDefault(); }));
  const ck = document.getElementById('ck');
  try { if (ck && !localStorage.getItem('ck')) ck.hidden = false; document.getElementById('ckok')?.addEventListener('click', () => { localStorage.setItem('ck', '1'); ck.hidden = true; }); } catch (e) {}
  const qf = document.getElementById('qf');
  if (qf) {
    const steps = [...qf.querySelectorAll('.stp')]; let i = 0;
    const show = () => { steps.forEach((s, k) => s.hidden = k !== i); qf.querySelector('#prev').hidden = i === 0; qf.querySelector('#next').hidden = i === steps.length - 1; window.scrollTo(0, 0); };
    qf.querySelector('#next').addEventListener('click', () => {
      for (const el of steps[i].querySelectorAll('input,select,textarea')) if (!el.checkValidity()) { el.reportValidity(); return; }
      i++; show();
    });
    qf.querySelector('#prev').addEventListener('click', () => { i--; show(); });
    show();
  }
});
