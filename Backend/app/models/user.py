from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator


ADMIN_PERMISSIONS = {
    "read:vehicles",
    "read:predictions",
    "write:listings",
    "read:marketplace",
    "write:mechanic_profile",
    "manage:admin",
    "manage:access_requests",
    "manage:disputes",
    "read:all_users",
}


class UserBase(BaseModel):
    name: str
    email: EmailStr
    role: str = Field(..., description="Roles: personal, consumer, diy, mechanic, admin")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def permissions(self) -> set[str]:
        role_permissions = {
            "personal": {"read:vehicles", "read:predictions"},
            "consumer": {"read:vehicles", "read:predictions"},
            "diy": {"read:vehicles", "write:listings", "read:marketplace"},
            "diy_peer": {"read:vehicles", "write:listings", "read:marketplace"},
            "mechanic": {"read:vehicles", "read:marketplace", "write:mechanic_profile"},
            "admin": ADMIN_PERMISSIONS,
        }
        return role_permissions.get(self.role, {"read:vehicles"})

    def has_permission(self, permission: str) -> bool:
        return permission in self.permissions


class ServiceEstimate(BaseModel):
    """A mechanic's estimate for one entry in services_offered."""

    name: str = Field(..., min_length=1, max_length=100)
    estimated_price: Optional[float] = Field(default=None, ge=0, le=100000)
    estimated_duration_minutes: Optional[int] = Field(
        default=None,
        ge=30,
        le=480,
        multiple_of=30,
        description="How long the appointment occupies once accepted.",
    )


class MechanicProfile(BaseModel):
    """
    Shop/business profile for a mechanic, keyed by the Firebase Auth UID.

    New profiles use structured location fields. `address` remains optional only
    so older clients/records can still be read while the project transitions.
    New saves from the current frontend use street_address/city/state/zip_code.
    """

    owner_id: str
    shop_name: str
    street_address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = Field(default=None, min_length=2, max_length=2)
    zip_code: Optional[str] = Field(default=None, pattern=r"^\d{5}$")
    address: Optional[str] = None
    phone: Optional[str] = None
    website_url: Optional[str] = None
    instagram_url: Optional[str] = None
    facebook_url: Optional[str] = None
    x_url: Optional[str] = None
    services_offered: List[str] = Field(default_factory=list)
    # None means "leave saved estimates unchanged" so older clients that
    # don't send this field can't wipe them.
    service_estimates: Optional[List[ServiceEstimate]] = None
    price_per_hour: Optional[float] = Field(None, ge=0)
    operating_hours: Optional[Dict[str, str]] = None

    @field_validator("state")
    @classmethod
    def normalize_state(cls, value: Optional[str]) -> Optional[str]:
        return value.strip().upper() if value else value


class DIYPeerProfile(UserBase):
    tools_available: List[str]
    zip_code: str
    willing_to_assist: bool = True
    price_to_rent: float
    price_to_buy: Optional[float] = None


# --- Admin Access Requests & Dispute/Support Ticket Models ---


class AdminAccessRequestCreate(BaseModel):
    reason: str = Field(..., min_length=5, max_length=1000)
    requester_name: Optional[str] = Field(default=None, max_length=120)


class AdminAccessRequestReview(BaseModel):
    decision: Literal["approved", "denied"]
    admin_notes: Optional[str] = Field(default=None, max_length=1000)


class SupportTicketCreate(BaseModel):
    source: Literal["tool_rental", "help_faq"] = "help_faq"
    category: str = Field(..., min_length=2, max_length=80)
    subject: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=10, max_length=4000)
    rental_id: Optional[str] = None
    tool_id: Optional[str] = None
    tool_name: Optional[str] = None
    appointment_id: Optional[str] = None
    other_party_uid: Optional[str] = None
    other_party_email: Optional[str] = None
    evidence_urls: List[str] = Field(default_factory=list)
    context: Dict[str, Any] = Field(default_factory=dict)


class SupportTicketUpdate(BaseModel):
    status: Optional[Literal["open", "in_review", "resolved", "closed"]] = None
    admin_notes: Optional[str] = Field(default=None, max_length=4000)
    resolution_summary: Optional[str] = Field(default=None, max_length=4000)
    follow_up_message: Optional[str] = Field(default=None, max_length=2000)