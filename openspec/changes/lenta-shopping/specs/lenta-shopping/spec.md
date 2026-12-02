## ADDED Requirements

### Requirement: Order action on recognized result
The system SHALL offer an order action alongside sharing after a completed recognition.

#### Scenario: Explicit shopping action
- **WHEN** the user selects order
- **THEN** the system SHALL show ingredient selection and explicit address transfer information before catalog requests.

### Requirement: Owned and reviewed shopping drafts
The system SHALL bind catalog drafts and product quotes to the owning session and current scan revision.

#### Scenario: Review products before creating a cart
- **WHEN** the user chooses a resolved store and specific products
- **THEN** the system SHALL display packaging, current prices, card conditions and valid quantities and require explicit confirmation.

#### Scenario: Unavailable or stale data
- **WHEN** a quote expires, the scan changes, a product is unavailable or price changes
- **THEN** the system SHALL reject stale creation and provide a safe retry through product selection.

### Requirement: Safe Lenta cart link
The system SHALL create links through the official MCP cart tool using verified product IDs and cart quantity quanta only.

#### Scenario: Confirmed cart creation
- **WHEN** the user confirms selected products and explicit omissions
- **THEN** the system SHALL return a verified HTTPS Lenta link and disclose that final address, availability and price are checked by Lenta.

#### Scenario: Duplicate or uncertain creation
- **WHEN** a creation request is repeated or times out after dispatch
- **THEN** the system SHALL return its known result or uncertain state without automatically repeating the external mutation.
