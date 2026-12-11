/* Personal product stars for the Market Visits picker. */
(function () {
  "use strict";
  const recordType = "market_visit_favorite";
  const keysByProduct = new WeakMap();
  let active;

  function currentOwner() {
    const auth = window.foodBrokerBaseAuth;
    const user = auth?.getCurrentUser?.();
    const profile = auth?.getCurrentProfile?.();
    if (!user?.id || !auth.client || auth.isPasswordRecovery?.() ||
        (profile?.id && profile.id !== user.id) || !["member", "admin", "super_user"].includes(profile?.role)) return "";
    return user.id;
  }

  function productKeys(product) {
    if (!keysByProduct.has(product)) {
      // A distributor switch can change the displayed member of the same catalog group.
      const ids = new Set([product.id, ...(product.aliasProductIds || [])].filter(Boolean));
      const prefix = product.isNewEventProduct ? "new:" : "stock:";
      const keys = [...ids].sort().map(id => prefix + id);
      for (const id of product.linkedLibraryIds || []) keys.push("new:" + id);
      keysByProduct.set(product, keys);
    }
    return keysByProduct.get(product);
  }

  function forCurrentUser() {
    const owner = currentOwner();
    if (active?.owner === owner) return active;
    let confirmed = new Set();
    let queue = Promise.resolve();
    const isCurrent = () => Boolean(owner && active === store && currentOwner() === owner);
    function requireOwner() {
      if (!isCurrent()) throw new Error("Open Market Visits again with your signed-in account.");
      return window.foodBrokerBaseAuth.client;
    }
    // Closing a picker mid-save and opening the next one must read after that save.
    function enqueue(operation) {
      const result = queue.then(() => operation(requireOwner()));
      queue = result.catch(() => {});
      return result;
    }
    const store = {
      owner,
      isCurrent,
      has: product => confirmed.size > 0 && isCurrent() && productKeys(product).some(key => confirmed.has(key)),
      load: () => enqueue(async client => {
        const keys = new Set();
        const pageSize = 500;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await client.from("app_records").select("record_key")
            .eq("owner_id", owner).eq("record_type", recordType).order("record_key").range(offset, offset + pageSize - 1);
          requireOwner();
          if (error) throw error;
          for (const row of data) keys.add(row.record_key);
          if (data.length < pageSize) break;
        }
        confirmed = keys;
      }),
      set: (product, starred) => enqueue(async client => {
        const keys = productKeys(product);
        if (!keys.length) throw new Error("This product has no catalog ID.");
        const table = client.from("app_records");
        const { error } = starred
          ? await table.upsert({ owner_id: owner, record_type: recordType, record_key: keys[0],
              data: {}, created_by: owner, updated_by: owner }, { onConflict: "owner_id,record_type,record_key" })
          : await table.delete().eq("owner_id", owner).eq("record_type", recordType)
              .in("record_key", keys.filter((key, index) => index === 0 || confirmed.has(key)));
        requireOwner();
        if (error) throw error;
        if (starred) confirmed.add(keys[0]);
        else keys.forEach(key => confirmed.delete(key));
      })
    };
    active = store;
    return store;
  }
  window.foodBrokerVisitFavorites = Object.freeze({ forCurrentUser });
})();
