from uuid import UUID
from pydantic import BaseModel, EmailStr

class UserProfileResponse(BaseModel):
    id: UUID
    keycloak_id: str
    username: str
    email: EmailStr
    full_name: str
    phone: str | None = None
    status: str
    is_email_verified: bool
    created_at: int
    updated_at: int

    class Config:
        from_attributes = True

class RoleResponse(BaseModel):
    id: UUID
    code: str
    name: str
    description: str | None = None

    class Config:
        from_attributes = True

class RoleApprovalAction(BaseModel):
    request_id: UUID
    status: str  # "approved" | "rejected"
    rejection_note: str | None = None

class StudentProfileCreate(BaseModel):
    nim: str
    study_program: str = "Sistem Informasi"
    batch_year: int

class EmployeeProfileCreate(BaseModel):
    nip: str | None = None
    nidn: str | None = None
    type: str  # Dosen | Laboran | Staf
    department: str = "Sistem Informasi"