# 25010 Characteristic: Reliability — ML engine edge cases.
# The dashboard's "How sure are we?" row grades the grouping metrics with
# colors. When the data is too small to cluster, the scores are placeholders
# (0.0), so the payload must say clustered=False — otherwise the UI shows a
# false red alarm for data that simply does not exist yet.

import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import pytest
from unittest.mock import MagicMock, patch
from ml_engine import run_kmeans_clustering, invalidate_ml_cache


def _make_db(routes_with_fleets, route_data=None):
    """Stub the two db queries run_kmeans_clustering makes: a grouped
    fleet-count query (.group_by().filter().all()) and a per-route RouteData
    lookup (.filter().first())."""
    db = MagicMock()

    class Row:
        def __init__(self, route, fleet_size):
            self.route = route
            self.fleet_size = fleet_size

    fleet_rows = [Row(r, n) for r, n in routes_with_fleets]

    def query_side_effect(*args, **kwargs):
        # One positional arg = the per-route RouteData lookup
        # (db.query(RouteData).filter(...).first()); the fleet-count query
        # takes several columns.
        q = MagicMock()
        if len(args) <= 1:
            q.filter.return_value.first.return_value = route_data
        else:
            q.filter.return_value.group_by.return_value.all.return_value = fleet_rows
        return q

    db.query.side_effect = query_side_effect
    return db


class FakeRouteData:
    def __init__(self, population=5000, road_length_km=5.0, daily_boardings=2000):
        self.population = population
        self.road_length_km = road_length_km
        self.daily_boardings = daily_boardings


@pytest.fixture(autouse=True)
def _clean_cache():
    invalidate_ml_cache()
    yield
    invalidate_ml_cache()


def test_too_few_routes_reports_not_clustered():
    # Two routes only: below the 3-route minimum for KMeans.
    db = _make_db([("ROUTE A", 10), ("ROUTE B", 4)], FakeRouteData())
    result = run_kmeans_clustering(db, "ROUTE A")
    assert result, "expected a payload even for tiny data"
    entry = result[0]
    assert entry["clustered"] is False
    assert entry["silhouette"] == 0.0
    assert entry["davies_bouldin"] == 0.0
    assert entry["calinski_harabasz"] == 0.0
    # The route itself still gets a plain GREEN verdict, no crash.
    assert entry["forecast_period"].startswith("GREEN")


def test_identical_densities_report_not_clustered():
    # 4 routes but every fullness value identical: nothing to separate.
    db = _make_db([("ROUTE A", 10), ("ROUTE B", 10), ("ROUTE C", 10), ("ROUTE D", 10)], FakeRouteData())
    result = run_kmeans_clustering(db, "ROUTE A")
    entry = result[0]
    assert entry["clustered"] is False


def test_real_clustering_reports_clustered_true():
    # Enough routes with different densities to actually cluster.
    routes = [("ROUTE A", 2), ("ROUTE B", 30), ("ROUTE C", 60),
              ("ROUTE D", 3), ("ROUTE E", 45), ("ROUTE F", 12)]
    db = _make_db(routes, FakeRouteData())
    result = run_kmeans_clustering(db, "ROUTE C")
    entry = result[0]
    assert entry["clustered"] is True
    # A real clustering should produce a nonnegative silhouette measurement.
    assert entry["silhouette"] >= 0.0


def test_unmeasured_route_is_unclassified_not_green():
    # No RouteData row at all: nothing was ever measured for this route, so it
    # must not receive an invented density and a GREEN verdict. The paper calls
    # this unclassified, and the figure's pseudocode returns the same.
    db = _make_db([("ROUTE A", 10), ("ROUTE B", 4), ("ROUTE C", 7)], route_data=None)
    entry = run_kmeans_clustering(db, "ROUTE A")[0]
    assert entry["forecast_period"].startswith("UNCLASSIFIED")
    assert entry["clustered"] is False
    assert entry["has_demographic_data"] is False
    assert entry["expected_renewals"] == 10


def test_all_routes_unmeasured_returns_unclassified_without_crashing():
    # Every route lacks a measurement: the frame is empty, so the engine must
    # answer unclassified rather than raise on an empty DataFrame.
    db = _make_db([("ROUTE A", 10), ("ROUTE B", 4)], route_data=None)
    entry = run_kmeans_clustering(db, "ROUTE B")[0]
    assert entry["forecast_period"].startswith("UNCLASSIFIED")
    assert entry["expected_renewals"] == 4


def test_density_is_units_per_thousand_boardings_per_km():
    # D = (n / (B x L)) x 1000, as Chapter 3 defines it. 50 active units over
    # 2,000 boardings on a 5 km route is 5 units per thousand boardings per km.
    db = _make_db([("ROUTE A", 50), ("ROUTE B", 10), ("ROUTE C", 5)],
                  FakeRouteData(daily_boardings=2000, road_length_km=5.0))
    entry = run_kmeans_clustering(db, "ROUTE A")[0]
    assert entry["model_confidence"] == "Fullness Score: 5.0"


def test_zero_boardings_is_unclassified():
    # A count of zero is a route with no measurement, not a division by zero.
    db = _make_db([("ROUTE A", 10), ("ROUTE B", 4)],
                  FakeRouteData(daily_boardings=0))
    entry = run_kmeans_clustering(db, "ROUTE A")[0]
    assert entry["forecast_period"].startswith("UNCLASSIFIED")


def test_zero_road_length_is_unclassified():
    # The length term is in the denominator too, so a route with no road length
    # recorded must wait for one rather than divide by zero.
    db = _make_db([("ROUTE A", 10), ("ROUTE B", 4)],
                  FakeRouteData(daily_boardings=2000, road_length_km=0))
    entry = run_kmeans_clustering(db, "ROUTE A")[0]
    assert entry["forecast_period"].startswith("UNCLASSIFIED")


def test_road_length_is_in_the_index():
    # Halving the corridor doubles the density: same fleet, same boardings,
    # half the kilometers.
    long_route = run_kmeans_clustering(
        _make_db([("R1", 20), ("R2", 5), ("R3", 9)],
                 FakeRouteData(daily_boardings=2000, road_length_km=10.0)), "R1")[0]
    invalidate_ml_cache()
    short_route = run_kmeans_clustering(
        _make_db([("R1", 20), ("R2", 5), ("R3", 9)],
                 FakeRouteData(daily_boardings=2000, road_length_km=5.0)), "R1")[0]
    assert long_route["model_confidence"] == "Fullness Score: 1.0"
    assert short_route["model_confidence"] == "Fullness Score: 2.0"


def test_population_no_longer_changes_the_density():
    # Population stays in the table as validation context but is not part of
    # the formula, so changing it alone must leave the density untouched.
    a = run_kmeans_clustering(_make_db([("R1", 20), ("R2", 5), ("R3", 9)],
                                       FakeRouteData(population=5000, road_length_km=5.0)), "R1")[0]
    invalidate_ml_cache()
    b = run_kmeans_clustering(_make_db([("R1", 20), ("R2", 5), ("R3", 9)],
                                       FakeRouteData(population=900000, road_length_km=5.0)), "R1")[0]
    assert a["model_confidence"] == b["model_confidence"]


def test_impossibly_high_count_is_flagged():
    # 20,000 boardings on a 1,000-resident catchment is twenty trips per
    # person per day, which no barangay produces.
    invalidate_ml_cache()
    db = _make_db([("HIGH ROUTE", 20), ("HIGH R2", 5), ("HIGH R3", 9)],
                  FakeRouteData(daily_boardings=20000, road_length_km=5.0, population=1000))
    entry = run_kmeans_clustering(db, "HIGH ROUTE")[0]
    assert entry["plausibility"] == "HIGH"
    assert entry["boardings_per_resident"] == 20.0
    assert "re-count" in entry["plausibility_note"]


def test_impossibly_low_count_is_flagged():
    # 1,000 boardings across 100,000 residents is one boarding per hundred
    # people, so the diary almost certainly missed part of the route.
    invalidate_ml_cache()
    db = _make_db([("LOW ROUTE", 20), ("LOW R2", 5), ("LOW R3", 9)],
                  FakeRouteData(daily_boardings=1000, road_length_km=5.0, population=100000))
    entry = run_kmeans_clustering(db, "LOW ROUTE")[0]
    assert entry["plausibility"] == "LOW"
    assert entry["boardings_per_resident"] == 0.01


def test_ordinary_count_passes_the_check():
    invalidate_ml_cache()
    db = _make_db([("OK ROUTE", 20), ("OK R2", 5), ("OK R3", 9)],
                  FakeRouteData(daily_boardings=2000, road_length_km=5.0, population=5000))
    entry = run_kmeans_clustering(db, "OK ROUTE")[0]
    assert entry["plausibility"] == "OK"
    assert entry["boardings_per_resident"] == 0.4


def test_missing_population_leaves_the_check_unrun():
    invalidate_ml_cache()
    db = _make_db([("NOPOP ROUTE", 20), ("NOPOP R2", 5), ("NOPOP R3", 9)],
                  FakeRouteData(daily_boardings=2000, road_length_km=5.0, population=None))
    entry = run_kmeans_clustering(db, "NOPOP ROUTE")[0]
    assert entry["plausibility"] == "UNCHECKED"
    assert entry["boardings_per_resident"] is None


def test_density_scales_with_the_fleet():
    # Doubling the active units doubles the index, which pins n as the
    # numerator rather than something the boarding term could absorb.
    invalidate_ml_cache()
    small = run_kmeans_clustering(
        _make_db([("FLEET R1", 10), ("FLEET R2", 5), ("FLEET R3", 9)],
                 FakeRouteData(daily_boardings=2000, road_length_km=5.0)), "FLEET R1")[0]
    invalidate_ml_cache()
    large = run_kmeans_clustering(
        _make_db([("FLEET R1", 20), ("FLEET R2", 5), ("FLEET R3", 9)],
                 FakeRouteData(daily_boardings=2000, road_length_km=5.0)), "FLEET R1")[0]
    assert small["model_confidence"] == "Fullness Score: 1.0"
    assert large["model_confidence"] == "Fullness Score: 2.0"
