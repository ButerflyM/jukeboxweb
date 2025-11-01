// public/app.js
const $q = document.getElementById('q');
const $btn = document.getElementById('btnSearch');
const $results = document.getElementById('results');
const $status = document.getElementById('status');

$btn.addEventListener('click', doSearch);
$q.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });

async function doSearch() {
  const q = $q.value.trim();
  if (!q) return;
  $status.textContent = 'Searching...';
  try {
    const r = await fetch(`/search?q=${encodeURIComponent(q)}`);
    if (!r.ok) throw new Error('search failed');
    const j = await r.json();
    renderResults(j.tracks.items);
    $status.textContent = '';
  } catch (e) {
    console.error(e);
    $status.textContent = 'Error searching. Try again.';
  }
}

function renderResults(items) {
  $results.innerHTML = '';
  if (!items || items.length === 0) { $results.innerHTML = '<li>No results</li>'; return; }
  items.forEach(t => {
    const li = document.createElement('li');
    const name = document.createElement('div');
    name.innerHTML = `<strong>${escapeHtml(t.name)}</strong> — <small>${t.artists.map(a=>a.name).join(', ')}</small>`;
    const btn = document.createElement('button');
    btn.textContent = 'Add';
    btn.onclick = () => addToQueue(t.uri, btn);
    li.appendChild(name);
    li.appendChild(btn);
    $results.appendChild(li);
  });
}

async function addToQueue(uri, btn) {
  btn.disabled = true;
  const prev = btn.textContent;
  btn.textContent = 'Sending...';
  try {
    const r = await fetch('/add-to-queue', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ uri })
    });
    if (!r.ok) {
      const err = await r.json().catch(()=>({}));
      $status.textContent = 'Error: ' + (err.error || 'could not send');
    } else {
      $status.textContent = 'Request sent ✅';
      setTimeout(()=>{ $status.textContent=''; }, 3500);
    }
  } catch (e) {
    console.error(e);
    $status.textContent = 'Error sending the request';
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
}

function escapeHtml(s){ return s.replace(/[&<>\\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c])); }