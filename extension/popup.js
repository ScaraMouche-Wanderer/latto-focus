const button = document.getElementById('toggle');
const status = document.getElementById('status');
async function update(operation) {
  button.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({operation});
    if (!result?.ok) throw new Error(result?.error || 'No response from extension');
    status.textContent = result.active ? 'On for this page' : 'Off · normal browser behavior';
    button.textContent = result.active ? 'Turn off' : 'Turn on';
    button.disabled = false;
  } catch (error) {
    status.textContent = 'Unavailable on this page. Open an ordinary website and try again.';
    status.title = error.message;
    button.textContent = 'Unavailable';
  }
}
button.addEventListener('click', () => update('toggle'));
update('state');
