/**
 * Realistic proxy fixture for testing proxy analyzer + WX-PROXY-DEF visitor.
 *
 * Covers:
 * - `$proxy: true` marker
 * - `load(view, params)` with function body (verbatim body capture target)
 * - `save(view, data)` with function body
 * - `result(data)` with function body
 * - Direct object assignment to `webix.proxy.cachedRest`
 */

webix.proxy.cachedRest = {
  $proxy: true,
  load(view, params) {
    return webix.ajax().headers({ 'X-User': USER_ID }).get('/api/v1/' + params.path);
  },
  save(view, data) {
    return webix.ajax().headers({ 'Content-Type': 'application/json' }).put('/api/v1/' + view.id, data);
  },
  result(data) {
    return data.items.map(function(it) {
      return { id: it.id, label: it.title };
    });
  }
};
