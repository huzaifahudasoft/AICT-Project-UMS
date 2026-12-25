# Domain boundaries

Each folder reserves one domain and describes a first read operation from the v1.0 contract. These are **type-only seams**, not a working service, runtime permission check, public endpoint or full database model. Do not instantiate an allow-all policy or a mock repository to satisfy a type.

| File         | Responsibility as the module grows                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.ts`  | Internal read projections now; strict Mongoose schemas, validators and named indexes later. Use the [exact collection registry](../lib/db/index.ts). `reports` has no collection.            |
| `policy.ts`  | Shape of a server-authorized scope. Derive from live identity, grants, ownership, assignment and state; never bind this type from the request.                                               |
| `repo.ts`    | Only scoped persistence queries. Return internal projections, not client objects. Transaction coordination belongs in the service.                                                           |
| `service.ts` | Interface shared by server pages and handlers. Validate the actor, apply policy, call the repository and map a safe DTO. Add mutations together with audit, transaction and outbox behavior. |
| `dto.ts`     | Explicit transport projection, independent of the DB type. Add strict Zod validators with each new input. Unknown fields are 422.                                                            |

IDs entering services are validated strings. Internal projections may use ObjectIds, Dates and Decimal128. Expose only permitted fields and serialize them intentionally. The `auth` lookup uses a server-computed hash, never a client-supplied principal. No type here replaces runtime checks or the [architecture contract](../../docs/ARCHITECTURE_CONTRACT.md).
