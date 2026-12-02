"""Validate a rendered Compose config for motormate.site without printing its secrets."""
import json
import sys

APP = "https://motormate.site"
API = "https://api.motormate.site"
KEY = "/run/secrets/firebase_service_account.json"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def main():
    spec = json.load(sys.stdin)
    frontend, backend = (spec["services"][name] for name in ("frontend", "backend"))
    args = frontend["build"]["args"]
    require(args.get("NEXT_PUBLIC_APP_URL") == APP, "Incorrect frontend build origin.")
    require(args.get("NEXT_PUBLIC_API_URL") == API, "Incorrect API build origin.")
    for name in ("FIREBASE_API_KEY", "FIREBASE_PROJECT_ID", "FIREBASE_AUTH_DOMAIN",
                 "FIREBASE_APP_ID", "FIREBASE_STORAGE_BUCKET", "FIREBASE_MESSAGING_SENDER_ID",
                 "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_UPLOAD_PRESET"):
        require(bool(args.get("NEXT_PUBLIC_" + name)), "Missing public build input: " + name)
    env = backend["environment"]
    origins = {s.strip() for s in env.get("CORS_ORIGINS", "").split(",")}
    require(APP in origins and "*" not in origins, "Incorrect API CORS origins.")
    require(bool(env.get("DATABASE_NAME")), "Missing database name.")
    require(env.get("MONGODB_URL", "").startswith(("mongodb+srv://", "mongodb://")), "Missing MongoDB URI.")
    require(env.get("FIREBASE_SERVICE_ACCOUNT_PATH") == KEY, "Incorrect Firebase credential target.")
    mounts = [v for v in backend.get("volumes", []) if v.get("target") == KEY]
    require(len(mounts) == 1 and mounts[0].get("read_only") and mounts[0].get("type") == "bind",
            "Expected one read-only Firebase credential bind.")
    for svc, port in ((frontend, 3000), (backend, 8000)):
        ports = svc.get("ports", [])
        require(len(ports) == 1 and str(ports[0].get("published")) == str(port)
                and ports[0].get("target") == port and ports[0].get("host_ip") == "127.0.0.1",
                "Unexpected host port or bind address.")
    print("Public origins, build inputs, database settings, read-only mount and loopback bindings verified.")


if __name__ == "__main__":
    main()
