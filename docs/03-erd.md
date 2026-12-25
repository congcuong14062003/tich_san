# ERD

```mermaid
erDiagram
  User ||--|| UserProfile : has
  User ||--|| UserSettings : has
  User ||--o{ Session : owns
  Session ||--o{ UsedRefreshToken : rotates
  User ||--o{ EmailToken : receives
  User ||--o{ RecoveryCode : owns
  User ||--o{ WorkspaceMember : joins
  Workspace ||--o{ WorkspaceMember : contains
  User }o--|| Role : assigned
  Role ||--o{ RolePermission : grants
  Permission ||--o{ RolePermission : receives
  User ||--o{ AuditLog : initiates
```

```mermaid
erDiagram
  Workspace ||--o{ Wallet : owns
  Workspace ||--o{ Transaction : owns
  Transaction ||--o{ TransactionEntry : posts
  Wallet ||--o{ TransactionEntry : receives
  Workspace ||--o{ Asset : registers
  Asset ||--o{ AssetPrice : values
  Workspace ||--o{ Portfolio : owns
  Portfolio ||--o{ PortfolioTransaction : records
  Portfolio ||--o{ PortfolioSnapshot : reports
  Portfolio ||--o{ Dividend : pays
  Workspace ||--o{ SavingsPlan : tracks
  Workspace ||--o{ FinancialGoal : targets
  FinancialGoal ||--o{ GoalContribution : contains
  Workspace ||--o{ Debt : tracks
  Debt ||--o{ DebtPayment : contains
  User ||--o{ Subscription : holds
  SubscriptionPlan ||--o{ Subscription : defines
  Subscription ||--o{ Payment : bills
  Payment ||--o{ PaymentEvent : reconciles
```

Sơ đồ đầu mô tả phạm vi Phase 1. Phase 2 triển khai Workspace, Wallet, Transaction, TransactionEntry, Asset, AssetPrice và Debt. Mỗi lần trả nợ dùng một Transaction có tiền gốc và lãi. Asset có thể tham chiếu Wallet nếu giá trị đã được tính trong số dư ví. Phần còn lại của sơ đồ là mô hình định hướng. Chi tiết cột, chỉ mục và bảng phụ được ghi trong thiết kế schema.
