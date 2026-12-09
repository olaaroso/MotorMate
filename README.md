# MotorMate

**Your garage, maintenance, mechanics, and tools — all in one place.**

MotorMate is a full-stack automotive maintenance and peer-to-peer tool rental platform developed as a Computer Science senior project at Farmingdale State College. It helps vehicle owners organize service records, identify potential maintenance needs, connect with mechanics, and borrow automotive tools without having to purchase them outright.

[Live application](https://motormate.site) · [GitHub repository](https://github.com/olaaroso/MotorMate) · [Deployment guide](deploy/README.md)

## Features

| Feature | Description |
| --- | --- |
| Dashboard | Responsive, vehicle-first dashboard for accessing the garage, maintenance, appointments, and rental services. |
| My Garage | Register vehicles by VIN, identify their powertrain, manage vehicle information, and track odometer readings. |
| Predictive Maintenance | Generate potential maintenance recommendations using a machine learning model, rule-based estimates, powertrain compatibility, and service history. |
| Service History | Record maintenance and component replacements, including completed mechanic work. |
| Find Mechanics | Discover nearby mechanics, request services, manage appointments, exchange messages, and leave verified reviews. |
| ToolDrop | List and rent automotive tools, search by location and category, and reserve available dates. |
| Tool Inventory & My Rentals | Manage incoming requests, reservations, pickup and return confirmations, condition reports, extensions, cancellations, and rental analytics. |
| Payments & Receipts | Simulated rental checkout, deposit holds, extension authorizations, saved payment methods, and itemized receipts. |
| Community | Create posts, discuss automotive issues, comment, vote, and mark solutions. |
| Account & Notifications | Account settings, password reset, account deletion, rental and service notifications, and help resources. |

### User workflows

- **Vehicle owners:** Add a vehicle, record mileage, generate maintenance recommendations, log completed work, and request mechanic services.
- **Tool borrowers:** Discover tools, submit rental requests, complete simulated checkout, communicate with the owner, and confirm pickup and return.
- **Tool owners:** Publish listings, manage availability and pricing, review requests, provide handoff instructions, and track rental activity and earnings.
- **Mechanics:** Manage shop information, respond to service requests, communicate with customers, and record completed work.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS, Lucide icons |
| Backend | Python, FastAPI, Uvicorn, Pydantic |
| Application database | MongoDB, Motor, PyMongo |
| Authentication & account data | Firebase Authentication, Firebase Admin SDK, Cloud Firestore |
| Machine learning | NumPy for production inference; PyTorch and MLflow for training and experimentation |
| Vehicle identification | NHTSA vPIC VIN decoding API |
| Location services | OpenStreetMap / Nominatim |
| Image uploads | Cloudinary, backend condition-evidence upload routes |
| Deployment | Docker, Docker Compose, Ubuntu VM, Cloudflare Tunnel |

## System Architecture

```mermaid
flowchart TD
    U[Vehicle owners, tool owners, borrowers and mechanics] --> F[Next.js frontend]
    F --> A[FastAPI backend]
    F --> FB[Firebase Authentication and Firestore]
    F --> CL[Cloudinary]
    A --> FA[Firebase Admin token verification]
    A --> DB[(MongoDB)]
    A --> VIN[NHTSA vPIC API]
    A --> GEO[OpenStreetMap / Nominatim]
    A --> ML[NumPy maintenance model]
    ML --> RULES[Powertrain filtering and maintenance rules]
    RULES --> HIST[Service history and replacement schedules]
    DB --> HIST
```

The frontend handles the user experience and authentication. The backend manages application workflows, verifies Firebase ID tokens on protected routes, and stores application records in MongoDB. Firestore supports account-related data used by the frontend.

## Predictive Maintenance

MotorMate combines a versioned neural network with deterministic maintenance rules and vehicle-specific compatibility checks.

### Prediction workflow

1. Decode the vehicle VIN through NHTSA vPIC and identify the powertrain as gasoline, diesel, hybrid, electric, or unknown. Users can manually select the powertrain if necessary.
2. Run the deployed multilayer perceptron (`maintenance-mlp-v1`) using normalized vehicle year and mileage.
3. Generate additional rule-based estimates using mileage, driving habits, climate, primary usage, and recent service information.
4. Filter recommendations that are incompatible with the vehicle's powertrain.
5. Check recorded part replacements and completed mechanic work. Eligible recent replacements can suppress corresponding recommendations for up to 90 days and 3,000 miles, provided both limits are satisfied.
6. Display estimated maintenance likelihoods, costs, recently serviced components, and separate scheduled replacement guidance.

### Electric and hybrid vehicle support

Powertrain-aware filtering prevents fully electric vehicles from receiving combustion-engine recommendations such as spark plugs, timing belts, and alternators. Generic transmission-flush predictions are also excluded for electric, hybrid, and unknown powertrains.

Electric vehicles can still receive compatible recommendations for brake pads, low-voltage batteries, and suspension struts. Scheduled maintenance guidance is separate from predicted component failures. The current Tesla Model 3 schedule includes cabin air filter replacement every two years and windshield wiper blade replacement annually; vehicles without verified intervals are directed to their owner's manual.

### Model implementation and limitations

The deployed model has a `2 → 64 → 32 → 3` architecture and produces scores for brake pads, timing belts, and low-voltage batteries. The backend loads committed, versioned NumPy weights rather than requiring PyTorch or MLflow during production inference. Predictions above the configured 0.50 threshold are considered before compatibility and history filtering.

The repository also includes experimental PyTorch training scripts using synthetic maintenance examples and MLflow experiment tracking. These scripts use a three-feature training configuration that differs from the current two-feature production release; running them does not automatically replace the deployed model.

**Important:** The model is a prototype, not a validated diagnostic tool. Scores and estimated repair costs are not confirmed failure probabilities or shop quotes. The system does not yet include a dedicated EV model trained on real-world high-voltage battery degradation, electric motor, or charging-system failures. Users should consult manufacturer guidance and qualified mechanics before making repair decisions.

## ToolDrop Rental Lifecycle

```mermaid
flowchart LR
    P[Pending request] -->|Owner accepts| A[Approved reservation]
    P -->|Owner rejects| R[Rejected]
    A --> H[Pickup pending]
    H --> T[Active rental]
    T --> D[Return pending]
    D --> C[Completed]
    P --> X[Cancelled]
    A --> X
```

The rental workflow includes date-based reservations, overlap checks, owner and borrower messages, handoff instructions, QR-assisted condition evidence, extension requests, and late-return handling. Rental and deposit states are tracked separately from the physical handoff status.

**Payment notice:** Checkout is simulated. MotorMate does not process real bank charges or deposits. Use test payment information only.

## Getting Started

### Prerequisites

- Git
- Node.js 22 and npm
- Python 3.13 (matches the production Docker image)
- A local MongoDB instance or a MongoDB Atlas database
- A Firebase project with Authentication and Firestore configured, including a server-side service account
- Cloudinary configuration for features that use image uploads

### 1. Clone the repository

```bash
git clone https://github.com/olaaroso/MotorMate.git
cd MotorMate
```

### 2. Configure and start the backend

Open a terminal in the repository root:

```powershell
cd Backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-runtime.txt
```

On macOS or Linux, activate the environment with `source .venv/bin/activate` instead.

Create `Backend/.env` with the following settings, replacing placeholders with your own configuration:

```dotenv
MONGODB_URL=mongodb://localhost:27017
DATABASE_NAME=car_repair_db
FIREBASE_SERVICE_ACCOUNT_PATH=/absolute/path/to/firebase-service-account.json
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
NOMINATIM_USER_AGENT=MotorMate/1.0
```

Start MongoDB if using a local instance, then start FastAPI:

```bash
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- API: http://localhost:8000
- Swagger documentation: http://localhost:8000/docs
- Health check: http://localhost:8000/health
- Readiness check: http://localhost:8000/ready

### 3. Configure and start the frontend

Open a second terminal in the repository root:

```bash
cd Frontend
npm ci
```

Create `Frontend/.env.local`:

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_FIREBASE_API_KEY=your-firebase-web-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-storage-bucket
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
NEXT_PUBLIC_FIREBASE_APP_ID=your-app-id
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=your-cloud-name
NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=your-upload-preset
```

Use Firebase web configuration from the same project as the backend service account. Enable the required authentication providers and configure appropriate Firestore security rules and Cloudinary upload restrictions.

```bash
npm run dev
```

Open **http://localhost:3000**.

Never commit `.env` files, database credentials, or Firebase service account private keys. The `NEXT_PUBLIC_*` variables are visible in the browser; do not use them for private secrets.

## Repository Structure

```text
MotorMate/
├── Backend/
│   ├── app/
│   │   ├── api/                 # FastAPI endpoints
│   │   ├── core/                # Configuration, database and authentication
│   │   ├── models/              # Data models
│   │   ├── services/            # Maintenance and application logic
│   │   ├── ml_pipeline/         # Model inference, training and weights
│   │   ├── tests/               # Backend tests
│   │   └── main.py              # FastAPI application
│   ├── scripts/                 # Model and development utilities
│   ├── requirements-runtime.txt  # Runtime dependencies
│   └── requirements.txt          # Runtime, test and training dependencies
├── Frontend/
│   ├── app/                     # Next.js pages and layouts
│   ├── components/              # Reusable UI components
│   ├── lib/                     # Firebase and application utilities
│   └── public/                  # Static assets
├── deploy/                      # Deployment instructions and configuration examples
├── docker-compose.production.yml
└── README.md
```

## Testing and Development

Backend (from `Backend/` with the virtual environment active):

```bash
python -m pip install -r requirements.txt
python -m pytest
```

A lightweight deployment-focused test suite is also available using the runtime dependencies:

```bash
python -m unittest app.tests.test_deployment -v
```

Frontend (from `Frontend/`):

```bash
npm run lint
npm run build
```

Use separate test identities and a dedicated test database for integration tests. Some tests require external services or a configured database. Verify cross-user authorization, rental approval and handoff flows, mechanic requests, notifications, prediction updates, and responsive desktop and mobile layouts before deploying changes.

## Deployment

MotorMate includes a production Docker Compose configuration with separate frontend and backend containers. The documented deployment uses an Ubuntu VM, MongoDB Atlas, Firebase, Cloudinary, and Cloudflare Tunnel. Public hostnames are configured as `motormate.site` and `api.motormate.site`.

The files `deploy/compose.env.example` and `deploy/backend.env.example` provide configuration templates. Follow the [deployment guide](deploy/README.md) and [cutover instructions](deploy/CUTOVER.md) before changing a running deployment. The backend readiness endpoint checks both database connectivity and model availability.

## Future Improvements

- Train and validate maintenance models on real-world, powertrain-specific service and failure data.
- Expand EV predictions to high-voltage battery health, drive units, charging systems, and thermal management when reliable data becomes available.
- Incorporate service history and mileage accumulation directly into model features and estimate future maintenance windows.
- Expand verified manufacturer-specific replacement schedules.
- Improve rental state-transition reliability, concurrency handling, and automated end-to-end test coverage.
- Integrate a production payment provider before supporting real financial transactions.

## Project Team

Farmingdale State College — Computer Science Senior Project, Fall 2026

- Kenneth Le Gare’
- Jason Martinez Maldonado
- Brian Santamaria
- Jonathan Williams
- Olamide Aroso

## Project Status

MotorMate is an academic prototype demonstrating the integration of automotive maintenance, predictive modeling, mechanic services, and peer-to-peer tool rentals in one web application. It is not a substitute for professional vehicle inspection, and its payment functionality is for demonstration purposes.
