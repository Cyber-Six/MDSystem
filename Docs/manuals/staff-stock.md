# Inventory and medicine release

Open Inventory. Check the active clinic before changing stock. Overview, Medical Items, Dispense Queue and Direct Release serve different tasks. Your grants control which workspaces and actions appear.

## Receive and adjust stock

1. With View stock and batches, find the correct item and inspect existing batches. Match the item, dosage or supply unit, batch reference, clinic and expiry against the receipt.
2. Receive stock permits adding the received quantity. Use a positive quantity. Confirm the destination and reopen the batch after saving. If the count did not refresh, check transaction history before entering it again.
3. With Adjust or split stock, verify the source, destination and amount before transfer. Confirm both the remaining source quantity and destination balance.
4. Create or edit item definitions and Delete item definitions change the shared item list. Check for a matching existing definition first. Escalate an in-use restriction rather than recreating a duplicate.

## Fulfill a request

Use Dispense Queue and verify the request, patient and location. View requests permits inspection. Approve or reject requests and Cancel requests are separate decisions. Approval alone leaves stock unchanged.

At collection, use Dispense approved requests. Check the eligible batches and actual quantity for each item. Confirm once. Check Completed, the linked transaction and the reduction in available units. If multiple batches were used, reconcile the sum against the release.

## Direct release

For a walk-in with no existing request, open Direct Release where authorized. Verify the recipient and release clinic before selecting stock. Check the proposed issue and follow the confirmation prompt. Reopen transaction history. Avoid using direct release to bypass an existing approved request.

## If stock or status conflicts

Refresh both the request and stock. A different staff member may have acted or a batch may no longer be eligible. Stop if the transaction already exists or the pickup location differs. Reconcile the physical handoff with the recorded transaction before retrying.

## Screen guide · Receive a delivery

![Inventory](../assets/screenshots/staff/annotated/stock-lookup.png)

1 Open Medical Items. 2 Search by item. 3 Check the definition and existing batches against the delivery.

![Correct item row](../assets/screenshots/staff/annotated/receive-stock.png)

1 Choose Supply on the matched item. Check that the form names the intended item.

![Add Supply](../assets/screenshots/staff/annotated/receive-batch.png)

2 Enter the lot. 3 Record positive units and check dosage and unit. 4 Confirm expiry. 5 Check clinic. 6 Choose Receive Supply once and reopen the batch.

## Screen guide · Release and reconcile medicine

![At pickup](../assets/screenshots/staff/annotated/approved-request.png)

1 Open Dispense Queue. 2 Select the clinic. Match the approved request and patient. 3 Choose Dispense. Approval alone leaves stock unchanged.

![Check allocation](../assets/screenshots/staff/annotated/dispense-batch.png)

4 Confirm actual units. 5 Check eligible batch and expiry. 6 Choose Complete once. Verify Completed, one transaction and the stock reduction before retrying.

![Only without a prior request](../assets/screenshots/staff/annotated/direct-release.png)

1 Open Direct Release. 2 Confirm clinic. 3 Find and verify the recipient. Select stock, confirm the release and check history.
