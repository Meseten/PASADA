# 25010 Characteristic: Reliability

import pandas as pd #data manipulation and data analysis
from datetime import datetime
from sqlalchemy.orm import Session #to talk to database(alchemy)
from sqlalchemy import func, or_
from database import FranchiseRecord, RouteData, get_pht_now #eto lang need for clustering since route data and franchise records lang need icompute to determine whether the route is saturated or not
import traceback

# sklearn drags scipy.stats behind it, and that import measured ~3 s of every
# cold engine boot (python -X importtime). Boot does not need it, so a daemon
# thread in the startup imports it while the window connects, and the estimate
# path (GET /predict/{route}) calls the same loader on a cache miss. Python's
# import lock serialises concurrent first calls and caches the modules, so later
# calls are dict lookups. PyInstaller still bundles it: the freezer reads
# imports inside functions too.
def load_sklearn():
    """Imports sklearn. Called by the startup warm-up and on an estimate."""
    from sklearn.cluster import KMeans #machine learning
    from sklearn.preprocessing import StandardScaler
    from sklearn.metrics import silhouette_score, davies_bouldin_score, calinski_harabasz_score
    return KMeans, StandardScaler, silhouette_score, davies_bouldin_score, calinski_harabasz_score

# PERFORMANCE CACHE
# serves as in-memory dictionary for the route cache, para hindi laging paulit-uit and computation kada efresh at mas bumilis ang performance and databse reads
_ML_CACHE = {}

def _cache_year():
    return get_pht_now().year


def _cache_get(route: str):
    """Return cached data only when it was built for the current PHT year.

    The fleet count depends on the current year, so a cache entry made on
    Dec 31 must not be served on Jan 1.
    """
    entry = _ML_CACHE.get(route)
    if isinstance(entry, dict) and entry.get("year") == _cache_year():
        return entry.get("data")
    if entry is not None:
        _ML_CACHE.pop(route, None)
    return None


def _cache_put(route: str, data):
    _ML_CACHE[route] = {"year": _cache_year(), "data": data}


def invalidate_ml_cache(route: str = None):
    """Invalidates cached ML data when writes occur."""
    # since may ml_cache kanina, once may update sa franchise record or route data, need iupdate yung ml to reflect, if walang invalidate endi sya madedelete so old data pa rin ang lalabas
    global _ML_CACHE
    if route:
        route_upper = str(route).strip().upper() #defense for typo, malagyan man ng space or small letter, msusunod pa rin yung standard
        if route_upper in _ML_CACHE:
            del _ML_CACHE[route_upper]
    else:
        _ML_CACHE.clear()

# A daily boarding count is checked against the resident population the route
# serves. The band below is a design threshold chosen by the researchers and
# anchored to published person-trip rates, where Manila recorded 2.2 trips per
# person per day and the highest city compared recorded 3.0 (JICA, 2015). A
# count above 3.0 is therefore far outside anything observed, and 0.05 marks a
# count too thin to be a full day.
# Population is not in the index; it exists to catch counts like these.
PLAUSIBLE_MIN = 0.05
PLAUSIBLE_MAX = 3.0


def _plausibility(boardings, population):
    """Return (verdict, boardings per resident, note) for one route."""
    if population is None or float(population) <= 0:
        return "UNCHECKED", None, ""
    per_resident = boardings / float(population)
    if per_resident > PLAUSIBLE_MAX:
        return "HIGH", per_resident, (
            f"{per_resident:.2f} boardings per resident per day sits above the "
            "3.0 design ceiling of this check, so re-count the route before "
            "trusting its tier."
        )
    if per_resident < PLAUSIBLE_MIN:
        return "LOW", per_resident, (
            f"{per_resident:.3f} boardings per resident per day, below the "
            "0.05 design floor of this check. The diary may have missed part "
            "of this route, so re-count before trusting its tier."
        )
    return "OK", per_resident, ""


def _unclassified(fleet_size):
    """The payload for a route that has no usable measurement."""
    return [{
        "forecast_period": "UNCLASSIFIED: No commuter count recorded yet",
        "expected_renewals": int(fleet_size),
        "model_confidence": "Not classified",
        "silhouette": 0.0,
        "davies_bouldin": 0.0,
        "calinski_harabasz": 0.0,
        "has_demographic_data": False,
        "clustered": False,
        "plausibility": "UNCHECKED",
        "plausibility_note": "",
        "boardings_per_resident": None,
        "feature_importances": [],
        "historical_trend": []
    }]


def run_kmeans_clustering(db: Session, target_route: str):
    global _ML_CACHE
    target_route = str(target_route).strip().upper()
    
    # Return from cache if valid for this year
    cached = _cache_get(target_route)
    if cached is not None:
        return cached

    try:
        # STEP 1: DATA EXTRACTION (Ignore deleted records)
        # Active fleet = operators renewed in the CURRENT year. The stored
        # is_active flag is never rolled over, so filtering on it kept old
        # years counted forever. A record with is_active=False is revoked now.
        current_year = get_pht_now().year
        fleet_counts = db.query( #imbis na i-pull yung 6,137 records into python, gumamit nalang ty ng  sqlite db engine. since db engine is written is C, it is faster to compile and compute so the output will just be push into python. this method will make it faster since instead of the 6, 137 data eating the ram, the db engine will just compute the fleet size per route and return the result to python. this is a better approach since it is faster and less memory intensive. 
            FranchiseRecord.route, 
            func.count(FranchiseRecord.id).label('fleet_size')
        ).filter(
            FranchiseRecord.is_deleted == False,
            or_(FranchiseRecord.is_active == True, FranchiseRecord.is_active.is_(None)),
            FranchiseRecord.issue_date >= datetime(current_year, 1, 1),
            FranchiseRecord.issue_date < datetime(current_year + 1, 1, 1),
            FranchiseRecord.operator_name.isnot(None),
            FranchiseRecord.operator_name != "",
        ).group_by(FranchiseRecord.route).all() #soft deletes, hindi pwede idelete yung mga franchise totally dahil may audit. so we just marked it as deleted, just like tombstones. minamarkahan na yung gantong record ay patay na at hindi na pwedeng buhayin, same principle with the sync_engine pag nag-edit and clerk A ng data ni Juan, at dinelete naman ni clerk B, both working on there own and offline, then nagonline sila ang nagsync. hindi babalik si Juan sa db dahil amy tombstone na sya. 
        
        if not fleet_counts:
            return []

        data = []
        fleet_lookup = {}
        for r in fleet_counts:
            route_name = str(r.route).strip().upper()
            fleet = r.fleet_size 
            
            route_info = db.query(RouteData).filter(RouteData.route_name == route_name).first()
            
            # EXCLUDE UNMEASURED ROUTES (no invented values)
            # A route with no recorded measurement is not classified at all.
            # Before, a missing row silently became population 5,000 and road 5.0 km,
            # which invented a density and painted the route GREEN. The paper says a
            # route whose count has not been encoded is excluded from the partition
            # and reported as unclassified, so it is skipped here instead.
            fleet_lookup[route_name] = fleet
            if route_info is None:
                continue

            boardings = route_info.daily_boardings
            road_km = route_info.road_length_km
            if boardings is None or boardings <= 0:
                continue
            if road_km is None or road_km <= 0:
                continue

            boardings = int(boardings)
            road_km = float(road_km)

            # Units per 1,000 boardings per kilometer, exactly as Chapter 3
            # defines it: D = (n / (B x L)) x 1000, with n the active fleet,
            # B the measured daily boardings and L the route length in km.
            # Population is not part of the index.
            density = (fleet * 1000) / (boardings * road_km)
            
            data.append({
                "route": route_name,
                "fleet_size": fleet,
                "boardings": boardings,
                "road_length": road_km,
                "population": route_info.population,
                "density": density
            })

        if not data:
            # Every active route is missing a recorded measurement, so there is
            # nothing to partition. The target route is unclassified, not GREEN.
            result = _unclassified(fleet_lookup.get(target_route, 0))
            _cache_put(target_route, result)
            return result

        # data prep, ialalgay into table y
        df = pd.DataFrame(data)
        
        # DYNAMIC CLUSTERING TO PREVENT SKLEARN CRASHES
        # since pwedeng may mga route na may 1 operator lang, or may 1 route lang, or may 1 density lang, so need to check if the data is enough to cluster, if not, just assign all to cluster 0 and severity 0
        unique_densities = df['density'].nunique()
        silhouette_val = 0.0
        davies_bouldin_val = 0.0
        calinski_harabasz_val = 0.0

        # If there are fewer than 3 data points or fewer than 2 unique densities, assign all to a single cluster and severity level.
        # hindi mo pwedeng hatiin sa tatlo, kung dalawa lang ang route. magkakaroon ng empty cluster. same when all the routes have the same density, mawawalan ng variance yung data.
        if len(df) < 3 or unique_densities < 2:
            df['cluster'] = 0
            df['severity'] = 0
        else:
            # Usually a cache hit: the startup warm-up already imported it.
            KMeans, StandardScaler, silhouette_score, davies_bouldin_score, calinski_harabasz_score = load_sklearn()
            # FIX: Cluster directly on density to ensure strict monotonic severity mapping
            # goal: get the raw density and convert it into a z-score. where z-score is one way to measure how far a number to the average of the whole group.
            # kmeans uses euclidean distance, so kailangan panay yung sukat. going back to formula, we used x1000, if we didn't scale it, the x1000 will inflate the geometry of data. and the computation will fail.
            # standardization removes the effect of the multiplir x1000, giving a clean, unbiased measure of distance before it even start to cluster. 
            features = ['density']
            X = df[features]
            scaler = StandardScaler()
            X_scaled = scaler.fit_transform(X)

            # once standardized, we can now cluster the data into 3 clusters. if there are only 2 unique densities, we will just cluster into 2 clusters. if there is only 1 unique density, we will just cluster into 1 cluster.
            # instead of hardcoding 3 clusters, we will dynamically set the number of clusters based on the number of unique densities. this will prevent sklearn from crashing when there are fewer than 3 unique densities.
            n_clusters = min(3, unique_densities)
            # random_state=42 ensures reproducibility of results, n_init=10 means the algorithm will run 10 times with different centroid seeds and return the best output in terms of inertia.
            # interia: is the sum of squared distances of samples to their closest cluster center. lower inertia means better clustering. but since we are not using inertia to evaluate the model, we will just use the default value of 10 for n_init.
            # to avoid the local_minima problem, we will use n_init=10 to run the algorithm 10 times with different centroid seeds and return the best output in terms of inertia. this will ensure that we get the best clustering result possible.
            # kunwari nagbranch ka ng tatlong KFC (kanto fried chicken), that's the centroids. if we put them in one kanto at the start, maga-agawan sila ng customers. samantalang bakante naman yung ibang kanto sa ibang street. that's the local trap, na sinosolve naman ng kmeans
            kmeans = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
            labels = kmeans.fit_predict(X_scaled)
            df['cluster'] = labels
            
            # Calculate silhouette score for model confidence
            # silhouette score measures how similar an object is to its own cluster compared to other clusters. The score ranges from -1 to 1, where a higher value indicates better clustering. A score near 0 indicates overlapping clusters, and negative values indicate that samples may have been assigned to the wrong cluster.
            # silhouette score has cohesion and separtion.
            # Cohesion measures how close the points in a cluster are to each other. Separation measures how far apart the clusters are from each other. 
            # A good clustering algorithm should have high cohesion and high separation.
            
            # davies bouldin score is a metric for evaluating clustering algorithms. It is defined as the average similarity ratio of each cluster with its most similar cluster, where similarity is defined as the ratio of within-cluster distances to between-cluster distances. 
            # Lower values indicate better clustering.
            
            # calinski harabasz score is another metric for evaluating clustering algorithms. It is defined as the ratio of the sum of between-cluster dispersion to the sum of within-cluster dispersion.
            # variance ratio criterion. Higher values indicate better clustering.
            # for example, if we have 3 clusters, and the points in each cluster are very close to each other, and the clusters are very far apart from each other, then the calinski harabasz score will be high. but if the points in each cluster are very far from each other, and the clusters are very close to each other, then the calinski harabasz score will be low.
            if len(df) >= 3 and n_clusters >= 2:
                try:
                    silhouette_val = silhouette_score(X_scaled, labels)
                    davies_bouldin_val = davies_bouldin_score(X_scaled, labels)
                    calinski_harabasz_val = calinski_harabasz_score(X_scaled, labels)
                # if any of the metrics fail to compute (e.g., due to numerical issues), we will catch the exception and set the scores to 0.0 as a fallback.
                # if there is an error on the validation metrics, the dahsboard will be corrupted and the workflow will stop. making the clients(toda operators), tigil pasada since the system will be offline.
                except Exception:
                    silhouette_val = 0.0
                    davies_bouldin_val = 0.0
                    calinski_harabasz_val = 0.0
            
            #severity mapping, since kmeans algorithm ay walang pakialam sa mga pangalan, random lang kung ano ang iflag nya asa green, orange, red. that's label flipping.
            # so we will map the cluster labels to severity levels based on the average density of each cluster. the cluster with the lowest average density will be mapped to severity 0 (GREEN), the cluster with the second lowest average density will be mapped to severity 1 (YELLOW), and the cluster with the highest average density will be mapped to severity 2 (RED).
            # compute the average density for each cluster and sort them to determine the severity mapping. This ensures that the severity levels are assigned in a consistent manner based on the actual density values, rather than the arbitrary cluster labels assigned by KMeans.
            cluster_densities = df.groupby('cluster')['density'].mean().sort_values()
            ranking_map = {cluster_id: rank for rank, (cluster_id, _) in enumerate(cluster_densities.items())}
            df['severity'] = df['cluster'].map(ranking_map)
        
        target_data = df[df['route'] == target_route]
        # Check if target_data is empty to avoid IndexError when accessing iloc[0]
        has_data = not target_data.empty
        clustered = bool(unique_densities >= 2 and len(df) >= 3)
        
        if target_data.empty:
            # The route has no recorded measurement, so it never entered the
            # partition. Report that plainly instead of inventing a tier: the
            # paper calls this unclassified, and a GREEN here would claim the
            # route was measured and found unsaturated when nothing was measured.
            result = _unclassified(fleet_lookup.get(target_route, 0))
            _cache_put(target_route, result)
            return result

        target_info = target_data.iloc[0]
        severity = int(target_info['severity'])
        fleet_val = int(target_info['fleet_size'])
        boardings_val = int(target_info['boardings'])
        road_val = float(target_info['road_length'])
        density_val = float(target_info['density'])

        # Population is not in the index. It is the independent check on the
        # count, so an impossible ratio is flagged for re-counting instead of
        # being trusted.
        plausibility, per_resident, plausibility_note = _plausibility(
            boardings_val, target_info.get('population'))

        # 25010: Usability — simple words lang sa user-facing labels, walang jargon.
        # Pumo-prefix pa rin ng GREEN/YELLOW/RED para sa color mapping ng dashboard.
        # dictionary, json formatting 
        status_map = {
            0: "GREEN: Not full yet, can accept new operators", 
            1: "YELLOW: Almost full, keep watch", 
            2: "RED: Full, stop accepting new operators"
        }
        
        max_fleet = df['fleet_size'].max() or 1
        max_boardings = df['boardings'].max() or 1
        max_road = df['road_length'].max() or 1
        max_density = df['density'].max() or 1
        
        importance_data = [
            {"factor": "Number of Active Operators", "weight": round((fleet_val / max_fleet) * 100, 1)},
            {"factor": "Measured Daily Boardings", "weight": round((boardings_val / max_boardings) * 100, 1)},
            {"factor": "Route Length (km)", "weight": round((road_val / max_road) * 100, 1)},
            {"factor": "Fullness Score", "weight": round((density_val / max_density) * 100, 1)}
        ]

        result = [{
            "forecast_period": status_map.get(severity, "GREEN: Not full yet — can accept new operators"), 
            "expected_renewals": fleet_val,  
            "model_confidence": f"Fullness Score: {round(density_val, 2)}",
            "silhouette": round(silhouette_val, 2),
            "davies_bouldin": round(davies_bouldin_val, 2),
            "calinski_harabasz": round(calinski_harabasz_val, 1),
            "has_demographic_data": has_data,
            # clustered=False means there were too few routes (or all densities
            # identical) to group anything — the three scores below are then
            # 0.0 placeholders, NOT real measurements, so the UI must not
            # color-grade them.
            "clustered": clustered,
            "plausibility": plausibility,
            "plausibility_note": plausibility_note,
            "boardings_per_resident": round(per_resident, 3) if per_resident is not None else None,
            "feature_importances": importance_data,
            "historical_trend": [] 
        }]
        
        # Save to Cache
        _cache_put(target_route, result)
        return result

    # Graceful degradation: If any unexpected error occurs, log the error and return an empty list to avoid crashing the entire application.
    # This ensures that the system remains operational even if the ML engine encounters an issue, allowing users to continue using other features of the application without interruption.    
    except Exception as e:
        print(f"ML Engine Crash: {e}")
        traceback.print_exc()
        return []