# CustoBase Multi-Store Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **3-Tier Role Isolation**: Only `admin_master` (`tiago.rodrigues2933@gmail.com` verified Google email or doc in `/masters/{uid}`) may create/edit/delete stores, replicate across stores, create user accounts, change roles, or delete logs. `admin` (`/admins/{uid}`) operates across all stores where listed in `memberIds` without managing stores or user accounts. `franqueado` accesses strictly their assigned store(s).
2. **Master Gate Store Isolation**: Every subcollection record under `/stores/{storeId}/...` validates `incoming().storeId == storeId`, verifies the parent `/stores/{storeId}` exists, and enforces that `request.auth.uid` is either `isAdminOrMaster()` or a current member in `get(/stores/{storeId}).data.memberIds`.
3. **Zero Spoofing of Bootstrapped Master**: `isBootstrappedMaster()` strictly requires `request.auth.token.email_verified == true && request.auth.token.email == 'tiago.rodrigues2933@gmail.com'`.
4. **No Self-Registration Privilege Escalation**: Regular password accounts cannot create their own `/users/{uid}` document or promote their role; only `isMaster()` provisions new users (except bootstrapped verified Master self-init).
5. **Immutable Activity Logs**: `/stores/{storeId}/auditLogs/{logId}` has `allow update: if false;` and strictly validates `incoming().userId == request.auth.uid` and `incoming().userEmail == request.auth.token.email`.
6. **Temporal & Structural Integrity**: All `createdAt`/`updatedAt` timestamps must equal `request.time`. All maps (`prices`, `monthlyPrices`, `monthlyManualCosts`) are strictly bounded (`<= 36` entries), and all arrays (`memberIds <= 50`, `assignedStoreIds <= 30`, `items <= 30`) are strictly bounded.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Email Spoofing Attack**: Unverified password account with `email == 'tiago.rodrigues2933@gmail.com'` and `email_verified == false` attempts to read `/masters/{uid}` or create `/stores/hacked`.
2. **Franchisee Cross-Store Read**: `franqueado` assigned only to `store_a` attempts `get` or `list` on `/stores/store_b/ingredients`.
3. **Admin Store Creation Violation**: `admin` (non-master) attempts to create `/stores/store_new` or update `/users/{otherUid}`.
4. **Role Self-Escalation**: `franqueado` attempts to update `/users/{selfUid}` setting `role: 'admin_master'`.
5. **Shadow Field Injection**: Member updates `/stores/matriz/products/prd_01` adding ghost field `isVerified: true`.
6. **Document ID Poisoning**: Master attempts to create `/stores/matriz/ingredients/../../evil$id` or 200-character ID.
7. **Timestamp Forgery**: Member attempts to create ingredient with client-supplied `createdAt` instead of `request.time`.
8. **Audit Log Tampering**: Any user (even Master) attempts `update` on `/stores/matriz/auditLogs/log_1`.
9. **Audit Log Identity Spoofing**: Member attempts to create `auditLogs` entry with `userEmail: 'tiago.rodrigues2933@gmail.com'` while signed in as another user.
10. **Negative Monetary Value**: Member updates `products/prd_01` with `sellingPrice: -10` or `packagingCost: -1`.
11. **PII Leak on Users**: `franqueado` attempts `get` on `/users/{otherUid}` or blanket `list` on `/users`.
12. **Orphan Subcollection Write**: Member attempts to create `/stores/nonexistent_store/ingredients/ing_1` where parent `/stores/nonexistent_store` does not exist.
