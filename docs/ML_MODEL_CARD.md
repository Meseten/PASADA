# PASADA Route Fullness Model Card

**Model:** KMeans clustering on one engineered feature, route fullness score
**Version:** ships with PASADA 0.82.31
**Owner:** PASADA project team, Naic LGU deployment
**Date:** December 8, 2026

---

## 1. Purpose

The model groups TODA routes by how crowded each route is, so the dashboard can
show GREEN, YELLOW, or RED without a clerk doing the arithmetic by hand. It is a
descriptive grouping, not a forecast and not a legal decision.

The score for a route is:

```
D = (n / (B * L)) * 1000
```

where `n` is the active fleet size, `B` is measured daily boardings, and `L` is
the route length in kilometers.

---

## 2. Inputs

| Input | Source | Required |
| :--- | :--- | :--- |
| Active fleet size | Count of non-deleted franchise records on the route issued in the current Philippine-time year, with an operator name | Yes |
| Daily boardings | Route data encoded by the office | Yes |
| Route length in km | Route data encoded by the office | Yes |
| Population | Route data, used only for plausibility | No |

A route with no recorded boardings or no recorded length is excluded from the
partition and reported as unclassified. It is never silently painted GREEN.

---

## 3. Method

1. Read one aggregate fleet count per route from SQLite.
2. Skip routes without a usable measurement.
3. Standardize the density feature.
4. Run KMeans with `random_state=42` and `n_init=10`.
5. Use at most three clusters, and fewer when there are fewer unique densities.
6. Rank clusters by mean density and map the lowest to GREEN, the next to
   YELLOW, and the highest to RED.
7. Report silhouette, Davies-Bouldin, and Calinski-Harabasz scores. If there are
   too few routes or too little variance to cluster, report `clustered: false`
   and zero scores as placeholders, not as measurements.

---

## 4. Data quality controls

- A route with no count is classified as unclassified.
- A count above 3.0 boardings per resident per day is flagged HIGH for a
  re-count.
- A count below 0.05 boardings per resident per day is flagged LOW for a
  re-count.
- Deleting or editing a record invalidates the ML cache for that route.
- All records are filtered by `is_deleted` before counting. The count uses records issued in the current year, because the stored `is_active` flag is never rolled over. Records whose `is_active` is false, and vacant slots, are excluded.
- The cache entry records the year it was built for and is rebuilt when the year changes.

---

## 5. Performance and evaluation

| Metric | Last recorded value | Source |
| :--- | :--- | :--- |
| Silhouette | 0.72 | `CURRENT_STATE.md` validation record |
| Davies-Bouldin | 0.39 | `CURRENT_STATE.md` validation record |
| Calinski-Harabasz | 151.2 | `CURRENT_STATE.md` validation record |
| ML unit tests | 15 passed | `backend/tests/test_ml_engine.py` |

These scores describe the recorded route set. They are not a guarantee that the
same partition will hold after the office adds or re-counts routes.

---

## 6. Limitations

- KMeans assumes roughly spherical clusters. With a single feature this is a
  ranking device more than a discovery model.
- The output is only as good as the encoded boarding counts and road lengths.
- A small number of routes can make clustering unstable, which is why the model
  falls back to a single cluster.
- The score does not include population, vehicle capacity, trip length, or time
  of day. Those are outside the current research scope.
- The model does not learn from user feedback and has no retraining pipeline.

---

## 7. Security and misuse

- The ML endpoint requires a signed-in account.
- Route names go through SQLAlchemy filters and are parameterized.
- Hostile route text returns an empty or unclassified result, not a server
  error. This is covered by `tests/live_security_pentest.py`.
- An attacker who can edit route data can influence the score. Audit logging
  and Admin-only data controls are the mitigation.
- The model must not be used as the sole reason to revoke a franchise. A human
  decision and the recorded measurement remain authoritative.

---

## 8. Monitoring

- Re-run `tests/test_ml_engine.py` after any change to the score formula.
- Recheck plausibility flags after every office data import.
- Treat a sudden change in cluster membership as a data-quality signal before
  treating it as a real change in route crowding.
