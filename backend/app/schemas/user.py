from datetime import datetime
from typing import Optional

from pydantic import BaseModel, EmailStr, field_validator, model_validator


from typing import Optional
from pydantic import BaseModel, EmailStr, field_validator, model_validator


class UserBase(BaseModel):
    """用户基础模型"""

    username: str
    email: EmailStr
    full_name: Optional[str] = None
    is_active: bool = True


class UserCreate(UserBase):
    """创建用户。"""

    password: str
    is_superuser: bool = False

    @field_validator("password")
    @classmethod
    def _password_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("密码不能为空")
        return value


class UserUpdate(BaseModel):
    """更新用户模型（明确区分“未提交”与“显式清空”）。

    - 字段整体未提交：保持原值。
    - 显式传 null / 空串：邮箱、密码这类必填字段视为“不修改”；full_name 可清空。
    - 空串密码同样视为“不修改”，避免把“留空不修改密码”写成空哈希。
    """

    username: Optional[str] = None
    email: Optional[EmailStr] = None
    full_name: Optional[str] = None
    password: Optional[str] = None
    is_active: Optional[bool] = None
    is_superuser: Optional[bool] = None

    @field_validator("username", "email", "password", mode="before")
    @classmethod
    def _blank_to_none(cls, value):
        if isinstance(value, str) and value.strip() == "":
            return None
        return value

    @model_validator(mode="after")
    def _drop_explicit_nulls(self) -> "UserUpdate":
        for field in ("username", "email", "password", "is_active", "is_superuser"):
            if field in self.model_fields_set and getattr(self, field) is None:
                self.model_fields_set.discard(field)
        return self


class UserInDB(UserBase):
    """数据库中的用户模型"""

    id: int
    is_superuser: bool
    created_at: datetime
    updated_at: datetime
    last_login: Optional[datetime] = None

    class Config:
        from_attributes = True


class User(UserInDB):
    """用户响应模型"""
