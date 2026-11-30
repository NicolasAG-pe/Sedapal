(function (global) {
  'use strict';
  global.createHMSupplyRegistry = function ({ root, apiFetch, notify }) {
    const el = name => root.querySelector('#padron-' + name);
    const form = el('form');
    const path = '/api/admin/padron';
    let current = null;
    let cursor = null;
    let searchVersion = 0;
    let auditVersion = 0;
    const fieldMap = { titular: 'name', distrito: 'district', zona: 'zone' };
    const { node, date, isAborted } = global.HMShared.ui;

    async function request(url, method, body) {
      const options = method ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
      const response = await apiFetch(url, options);
      const data = await response.json();
      if (!response.ok) throw new Error(data.mensaje || 'No se pudo consultar el padrón.');
      return data;
    }

    function clear() {
      form.reset();
      form.hidden = true;
      current = null;
    }

    function edit(entry) {
      clear();
      current = entry;
      el('form-status').textContent = '';
      el('form-title').textContent = entry ? 'Editar suministro ' + entry.numero_suministro : 'Agregar suministro';
      el('number').value = entry?.numero_suministro || '';
      el('number').readOnly = Boolean(entry);
      for (const [key, field] of Object.entries(fieldMap)) el(field).value = entry?.[key] || '';
      el('dni').required = !entry;
      for (const field of ['dni', 'contact', 'contact-clear', 'self-email', 'enabled']) el(field).disabled = Boolean(entry?.registrado);
      el('self-email').checked = entry?.correo_autogestionado ?? true;
      el('enabled').checked = entry?.habilitado ?? true;
      form.hidden = false;
      el(entry ? 'name' : 'number').focus();
    }

    async function audit(supply) {
      const version = ++auditVersion;
      el('audit-title').textContent = 'Historial del suministro ' + supply;
      el('events').replaceChildren();
      el('audit').hidden = false;
      el('audit-title').focus();
      try {
        const { items } = await request(path + '/' + supply + '/auditoria');
        if (version !== auditVersion) return;
        const actions = { alta: 'Alta en padrón', edicion: 'Edición', vinculacion: 'Cuenta vinculada', carga_demo: 'Carga sintética' };
        const events = items.map(event => node('li', null,
          [date(event.fecha, true), actions[event.accion], event.actor_id && 'Usuario ' + event.actor_id,
            event.cambios.join(', ')].filter(Boolean).join(' · ')));
        el('events').replaceChildren(...(events.length ? events : [node('li', null, 'Sin movimientos registrados.')]));
      } catch (error) { if (!isAborted(error)) notify(error.message); }
    }

    async function unlink(entry) {
      if (!global.confirm('¿Desvincular la cuenta del suministro ' + entry.numero_suministro +
        ' y bloquear su registro? Se cerrará el acceso de la cuenta vinculada.')) return;
      try {
        await request(path + '/' + entry.numero_suministro, 'PATCH', { desvincular: true });
        clear();
        await load();
        notify('Cuenta desvinculada y registro bloqueado.', true);
      } catch (error) { if (!isAborted(error)) notify(error.message); }
    }

    function row(entry) {
      const tr = node('tr');
      const status = entry.registrado ? (entry.cuenta_activa ? 'Registrada · Activa' : 'Registrada · Suspendida') :
        (entry.habilitado ? 'Sin cuenta · Habilitado' : 'Sin cuenta · Bloqueado');
      for (const value of [entry.numero_suministro, entry.titular, entry.distrito + ' · ' + entry.zona, entry.dni_mascarado, [status, entry.correo_cuenta].filter(Boolean).join(' · ')]) {
        tr.append(node('td', null, value));
      }
      const actions = node('td');
      const buttons = [['Editar', () => edit(entry)], ['Historial', () => audit(entry.numero_suministro)]];
      if (entry.registrado) buttons.push(['Desvincular', () => unlink(entry)]);
      for (const [label, handler] of buttons) {
        const button = node('button', 'btn btn-ghost', label);
        button.type = 'button';
        button.addEventListener('click', handler);
        actions.append(button);
      }
      tr.append(actions);
      return tr;
    }

    async function load(append = false) {
      const version = ++searchVersion;
      const filter = el('filter').value.trim();
      const type = el('filter-type').value;
      const query = {};
      if (filter) query[type] = filter;
      if (append && cursor) query.desde = cursor;
      if (!append) el('rows').replaceChildren();
      el('status').textContent = 'Cargando padrón…';
      el('more').hidden = true;
      try {
        const { items, siguiente } = filter && type !== 'suministro'
          ? await request(path + '/buscar', 'POST', query)
          : await request(path + '?' + new URLSearchParams(query));
        if (version !== searchVersion) return;
        cursor = siguiente;
        el('rows').append(...items.map(row));
        el('more').hidden = !cursor;
        el('status').textContent = el('rows').children.length ? '' :
          (cursor ? 'Sin coincidencias en este tramo. Usa «Ver más» para continuar.' : 'No hay suministros para esta búsqueda.');
      } catch (error) {
        if (version === searchVersion && !isAborted(error)) el('status').textContent = error.message;
      }
    }

    el('search').addEventListener('submit', event => { event.preventDefault(); load().catch(error => notify(error.message)); });
    el('filter').addEventListener('input', () => { cursor = null; el('more').hidden = true; });
    el('filter-type').addEventListener('change', () => {
      cursor = null;
      el('more').hidden = true;
      const type = el('filter-type').value;
      const filter = el('filter');
      const size = type === 'dni' ? 8 : 9;
      filter.value = '';
      filter.type = type === 'correo' ? 'email' : 'text';
      filter.inputMode = type === 'correo' ? 'email' : 'numeric';
      filter.maxLength = type === 'correo' ? 120 : size;
      filter.pattern = type === 'correo' ? '.*' : '[0-9]{' + size + '}';
    });
    el('new').addEventListener('click', () => edit(null));
    el('cancel').addEventListener('click', clear);
    el('more').addEventListener('click', () => load(true).catch(error => notify(error.message)));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const release = global.HMShared.ui.beginForm(form);
      if (!release) return;
      try {
        const values = Object.fromEntries(Object.entries(fieldMap).map(([key, field]) => [key, el(field).value]));
        if (!current) values.numero_suministro = el('number').value;
        if (!current?.registrado) {
          values.habilitado = el('enabled').checked;
          values.correo_autogestionado = el('self-email').checked;
          if (el('dni').value) values.dni = el('dni').value;
          if (el('contact-clear').checked) values.contacto_autorizado = null;
          else if (el('contact').value) values.contacto_autorizado = el('contact').value;
        }
        await request(current ? path + '/' + current.numero_suministro : path, current ? 'PATCH' : 'POST', values);
        clear();
        await load();
        notify('Padrón actualizado.', true);
      } catch (error) {
        if (!isAborted(error)) el('form-status').textContent = error.message;
      } finally {
        release();
      }
    });
    return { clear, load };
  };
})(window);
