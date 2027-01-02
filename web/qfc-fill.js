/* «Добрать из базы» beside the questions of «Вычислить выражение»: what the code lacked is read from a base of the
 * user's list, with no agent. The worker runs the code and says what to read next (bsl-form-analysis mock-fill.mjs),
 * BSLManager reads the base (/manager/mock-fill) by its masking rules; the base is not changed. */
(function (root) {
    'use strict';
    var seq = 0, waiting = {}, bases = null, KEY = 'qfcFillBase', send = null;

    function call(body) {
        return new Promise(function (resolve, reject) {
            var id = 'qfcfill-' + (++seq);
            waiting[id] = { resolve: resolve, reject: reject };
            send({ cmd: 'baseManager', method: 'POST', path: '/manager/mock-fill', body: JSON.stringify(body), request_id: id });
        });
    }
    function onMessage(d) {
        var own = Object.prototype.hasOwnProperty.call(waiting, d.request_id) ? waiting[d.request_id] : null;
        if (!own) return;
        delete waiting[d.request_id];
        var body = d.body && typeof d.body === 'object' ? d.body : null;
        if (d.status === 404) own.reject(Error('BSLManager этой версии не читает данные для вычисления: перезапустите BSLEdit после обновления.'));
        else if (d.error || !body || d.status >= 400) own.reject(Error(d.error || body && body.error || 'Менеджер ответил ошибкой ' + d.status));
        else own.resolve(body);
    }
    function read(request, alive) {
        request.action = 'start';
        return call(request).then(function (started) {
            var wait = function () {
                return call({ action: 'wait', id: started.id }).then(function (r) {
                    if (!alive()) throw Error('');
                    if (!r.done) return wait();
                    if (r.error) throw Error(r.error);
                    return r.result;
                });
            };
            return wait();
        });
    }
    function rows(n) {
        var d = n % 10, h = n % 100;
        return n + (d === 1 && h !== 11 ? ' строка' : d > 1 && d < 5 && (h < 12 || h > 14) ? ' строки' : ' строк');
    }
    /* What came of the loop, in a line or two: the base, the rows added, what was cut or not read. */
    function said(report, name) {
        var added = report.passes.reduce(function (n, p) { return n + (p.added || 0); }, 0);
        var cut = (report.truncated || []).map(function (t) { return t.table; }).filter(function (t, i, all) { return all.indexOf(t) === i; });
        var failed = report.failed || [];
        return 'Данные базы «' + name + '»: добавлено ' + rows(added) + (report.stopped === 'complete' ? '' : ', ' + report.reason)
            + (cut.length ? '. Не целиком: ' + cut.slice(0, 5).join(', ') + (cut.length > 5 ? ' и ещё ' + (cut.length - 5) : '') : '')
            + (failed.length ? '. Не прочитано: ' + failed[0].what + (failed.length > 1 ? ' и ещё ' + (failed.length - 1) : '') : '');
    }
    /* job: { link, infobase, name }; step(job) runs the code; progress(text). Resolves { mocks, report }. */
    function loop(job, step, progress, alive) {
        var go = function (state, answer, pass) {
            progress(pass ? 'Проход ' + pass + ': код выполняется…' : 'Код выполняется…');
            return step({ fill: { link: job.link }, fill_state: state, fill_answer: answer }).then(function (r) {
                if (!alive()) throw Error('');
                var s = r.fill;
                if (s.action === 'stop') return { mocks: s.state.mocks, report: s.report };
                var request = { infobase: job.infobase, depth: s.state.limits.depth, limit: s.state.limits.rows, root: s.root || '' };
                if (s.start) { if (s.link) request.link = s.link; } else request.needs = JSON.stringify(s.needs);
                progress(s.start ? 'Читаются данные базы «' + job.name + '»… Первое подключение занимает до двух минут.'
                    : 'Проход ' + (pass + 1) + ': чтение базы, запросов — ' + s.needs.length);
                return read(request, alive).catch(function (error) {
                    // The first read that fails leaves nothing; a later one ends the loop with what there is.
                    if (s.start || !alive()) throw error;
                    return { failed: error.message };
                }).then(function (given) { return go(s.state, given, s.start ? pass : pass + 1); });
            });
        };
        return go(null, null, 0);
    }
    function attach(dlg, opts) {
        send = opts.send;
        var el = dlg.el, box = el('div', 'qfc-fill'), open = true, session = opts.session;
        var pick = el('select', 'qfc-input'); pick.setAttribute('aria-label', 'База, из которой добрать данные');
        var link = el('input', 'qfc-input'); link.type = 'text'; link.spellcheck = false;
        link.placeholder = 'Ссылка на объект: e1cib/data/…'; link.setAttribute('aria-label', 'Навигационная ссылка на объект, с которым работает код');
        link.title = 'Документ или другой объект, с которым работает код: сначала берутся его данные и движения. Не обязательна. Такую же ссылку принимает значение параметра с типом «Значение метаданных».';
        link.value = session.fillLink || '';
        var button = el('button', '', 'Добрать из базы'); button.type = 'button'; button.disabled = true;
        button.title = 'Прочитать из базы то, чего не хватило коду, и вычислить снова. База не изменяется.';
        var status = el('div', 'qfc-fill-said', session.filledSaid || ''); status.setAttribute('role', 'status');
        [pick, link, button, status].forEach(function (x) { box.appendChild(x); });
        dlg.list.parentNode.insertBefore(box, dlg.list.nextSibling);
        var say = function (text, failed) { status.textContent = text; status.classList.toggle('qfc-failed', !!failed); };
        var close = dlg.close; dlg.close = function () { open = false; close(); };
        var alive = function () { return open; };
        var fillList = function () {
            pick.textContent = '';
            bases.forEach(function (b) { pick.appendChild(new Option(b.name, b.id)); });
            var last = ''; try { last = localStorage.getItem(KEY) || ''; } catch (e) { last = ''; }
            [last, opts.infoBase, session.fillBase].forEach(function (id) { if (id && bases.some(function (b) { return b.id === id; })) pick.value = id; });
            button.disabled = !bases.length;
            if (!bases.length) say('В списке 1С нет баз.');
        };
        if (bases) fillList();
        else call({ action: 'bases' }).then(function (r) { bases = r.infobases || []; if (open) fillList(); }, function (error) { if (open) say(error.message, true); });
        button.addEventListener('click', function () {
            if (link.value.trim() && !BslFormAnalysis.fillLinkRef(link.value)) { say('Ссылка нужна вида e1cib/data/Документ.Имя?ref=… — её даёт «Получить ссылку» в 1С.', true); link.focus(); return; }
            if (!opts.take()) return;
            var base = bases.filter(function (b) { return b.id === pick.value; })[0];
            try { localStorage.setItem(KEY, base.id); } catch (e) { /* the choice lasts this window */ }
            // Data of one base and another do not mix.
            if (session.fillBase && session.fillBase !== base.id) { session.filled = null; session.filledSaid = ''; }
            session.fillBase = base.id; session.fillLink = link.value.trim();
            [pick, link, button].forEach(function (x) { x.disabled = true; });
            loop({ link: session.fillLink, infobase: base.id, name: base.name }, opts.step, function (text) { if (open) say(text); }, alive).then(function (r) {
                if (!open) return;
                session.filled = r.mocks; session.filledSaid = said(r.report, base.name);
                dlg.close();
                opts.done();
            }).catch(function (error) {
                if (!open) return;
                [pick, link, button].forEach(function (x) { x.disabled = false; });
                say('Данные не добраны: ' + (error && error.message || error), true);
            });
        });
    }
    /* send: the messages of the page to its host (viewer.js). */
    var api = { connect: function (fn) { send = fn; }, attach: attach, onMessage: onMessage, loop: loop, said: said, call: call };
    if (typeof module === 'object' && module.exports) module.exports = api; else root.QfcFill = api;
}(typeof window === 'object' ? window : globalThis));
