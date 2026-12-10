"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { DomainError } from "@/shared/validation";
import { actorTransaction } from "@/shared/db/context";
import {
  createStore,
  reassignStore,
  saveDistributor,
} from "@/modules/distribution/service";
import { receiveInventory } from "@/modules/distribution/inventory";
import {
  deliverConsignment,
  reportConsignmentSale,
  reportRetailSellthrough,
} from "@/modules/distribution/transfers";
import { saveConsignmentTerms } from "@/modules/distribution/terms";
import {
  reverseStoreReceipt,
  saveCustodyHandoff,
  saveStoreReceipt,
} from "@/modules/distribution/receipts";
import {
  recordAdjustment,
  resolveLoss,
} from "@/modules/distribution/adjustments";
import {
  saveCommercialReturn,
  saveCreditApplication,
} from "@/modules/distribution/returns";
import { payCommission } from "@/modules/distribution/commissions";
import { requireActor } from "@/modules/identity/service";
import { authClient } from "@/modules/identity/supabase";
import {
  localAuthEnabled,
  localLogin,
  localLogout,
} from "@/modules/identity/local";
import { saveCustomer } from "@/modules/crm/service";
import { saveProduct } from "@/modules/catalog/service";
import {
  saveOrder,
  transitionOrder,
  saveDelivery,
} from "@/modules/orders/service";
import {
  recordPayment,
  reversePayment,
  savePaymentMethod,
} from "@/modules/payments/service";
import { saveSupplier } from "@/modules/suppliers/service";
import { saveExpenseEntry, settleExpense } from "@/modules/expenses/service";
import { saveExpenseConcept } from "@/modules/expenses/concepts";
import type { ExpenseConceptOption } from "@/modules/expenses/domain";
import {
  saveEmployee,
  saveLaborEntry,
  payLabor,
  cancelLaborPayment,
} from "@/modules/labor/service";
import { saveLauraMembership } from "@/modules/funds/service";
import {
  createCompany,
  updateSettings,
  inviteMember,
  updateMember,
  acceptInvitation,
  previewInvitation,
  resendOwnerInvitation,
  revokeInvitation,
} from "@/modules/companies/service";
import {
  saveAccount,
  initializeOwnerAccounts,
  payCreditCard,
  cancelCardPayment,
} from "@/modules/accounts/service";
const fields = (form: FormData) => Object.fromEntries(form.entries());
const str = (form: FormData, key: string) => String(form.get(key) ?? "");
function laborPath(slug: string, form: FormData) {
  const query = new URLSearchParams();
  for (const key of ["start", "end"]) {
    const value = str(form, key);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) query.set(key, value);
  }
  return `/${slug}/mano-de-obra${query.size ? `?${query}` : ""}`;
}
export async function employeeAction(slug: string, form: FormData) {
  return perform(laborPath(slug, form), (actor) =>
    saveEmployee(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}
export async function laborEntryAction(slug: string, form: FormData) {
  return perform(laborPath(slug, form), (actor) =>
    saveLaborEntry(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}
export async function laborPaymentAction(slug: string, form: FormData) {
  return perform(laborPath(slug, form), (actor) =>
    payLabor(actor, slug, {
      ...fields(form),
      entry_ids: form.getAll("entry_ids"),
    }),
  );
}
export async function cancelLaborPaymentAction(slug: string, form: FormData) {
  return perform(laborPath(slug, form), (actor) =>
    cancelLaborPayment(
      actor,
      slug,
      str(form, "payment_id"),
      str(form, "reason"),
    ),
  );
}
function failure(error: unknown) {
  if (error instanceof ZodError)
    return error.issues[0]?.message ?? "Revisa los datos.";
  if (error instanceof DomainError) return error.message;
  if ((error as { code?: string })?.code === "P2002")
    return "Ya existe un registro con estos datos.";
  console.error(
    "ERP operation failed",
    error instanceof Error ? error.name : "UnknownError",
  );
  return "No se pudo guardar. Revisa los datos o contacta al administrador.";
}
async function perform(
  path: string,
  work: (actor: string) => Promise<unknown>,
  next?: (result: unknown) => string,
) {
  const actor = await requireActor();
  let target = path;
  try {
    const result = await work(actor.id);
    target = next ? next(result) : path;
    revalidatePath("/", "layout");
  } catch (error) {
    redirect(
      `${path}${path.includes("?") ? "&" : "?"}message=${encodeURIComponent(failure(error))}`,
    );
  }
  redirect(target);
}
export async function customerAction(slug: string, form: FormData) {
  return perform(`/${slug}/clientes`, (actor) =>
    saveCustomer(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}
export async function productAction(slug: string, form: FormData) {
  return perform(`/${slug}/productos`, (actor) =>
    saveProduct(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
      allows_fractional: form.has("allows_fractional"),
    }),
  );
}
export async function orderAction(slug: string, form: FormData) {
  const orderId = str(form, "id");
  return perform(
    `/${slug}/pedidos/${orderId || "nuevo"}`,
    (actor) =>
      saveOrder(actor, slug, {
        ...fields(form),
        id: orderId || undefined,
        items: JSON.parse(str(form, "items")),
      }),
    (result) => `/${slug}/pedidos/${(result as { id: string }).id}`,
  );
}
export async function transitionAction(
  slug: string,
  orderId: string,
  next: "CONFIRMED" | "CANCELLED",
) {
  return perform(`/${slug}/pedidos/${orderId}`, (actor) =>
    transitionOrder(actor, slug, orderId, next),
  );
}
export async function deliveryAction(
  slug: string,
  orderId: string,
  form: FormData,
) {
  return perform(`/${slug}/pedidos/${orderId}`, (actor) =>
    saveDelivery(actor, slug, orderId, fields(form)),
  );
}
export async function paymentMethodAction(slug: string, form: FormData) {
  return perform(`/${slug}/configuracion`, (actor) =>
    savePaymentMethod(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}
export async function paymentAction(slug: string, form: FormData) {
  return perform(`/${slug}/pedidos/${str(form, "order_id")}`, (actor) =>
    recordPayment(actor, slug, fields(form)),
  );
}
export async function reversalAction(slug: string, form: FormData) {
  return perform(`/${slug}/pagos`, (actor) =>
    reversePayment(actor, slug, str(form, "payment_id"), str(form, "reason")),
  );
}
export async function expenseConceptAction(
  slug: string,
  _previous: { message: string; concept?: ExpenseConceptOption },
  form: FormData,
): Promise<{ message: string; concept?: ExpenseConceptOption }> {
  const actor = await requireActor();
  try {
    const concept = await saveExpenseConcept(actor.id, slug, fields(form));
    revalidatePath(`/${slug}/gastos`);
    return { message: "Concepto agregado.", concept };
  } catch (error) {
    return { message: failure(error) };
  }
}
export async function expenseAction(slug: string, form: FormData) {
  return perform(`/${slug}/gastos`, (actor) =>
    saveExpenseEntry(actor, slug, {
      ...fields(form),
      paid: str(form, "paid") === "true",
      ...(form.has("items") ? { items: JSON.parse(str(form, "items")) } : {}),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}
export async function settingsAction(slug: string, form: FormData) {
  return perform(`/${slug}/configuracion`, (actor) =>
    updateSettings(actor, slug, fields(form)),
  );
}
export async function lauraMembershipAction(slug: string, form: FormData) {
  return perform(`/${slug}/configuracion`, (actor) =>
    saveLauraMembership(actor, slug, str(form, "laura_membership_id")),
  );
}
export async function inviteAction(slug: string, form: FormData) {
  return perform(`/${slug}/configuracion`, (actor) =>
    inviteMember(actor, slug, fields(form)),
  );
}
export async function revokeInviteAction(slug: string, form: FormData) {
  return perform(`/${slug}/configuracion`, (actor) =>
    revokeInvitation(actor, slug, str(form, "invitation_id")),
  );
}
export async function memberAction(slug: string, form: FormData) {
  return perform(`/${slug}/configuracion`, (actor) =>
    updateMember(actor, slug, { ...fields(form), active: form.has("active") }),
  );
}
export async function companyAction(form: FormData) {
  return perform("/platform", (actor) => createCompany(actor, fields(form)));
}
export async function resendOwnerAction(form: FormData) {
  return perform("/platform", (actor) =>
    resendOwnerInvitation(actor, str(form, "company_id")),
  );
}
export async function acceptAction(form: FormData) {
  if (localAuthEnabled())
    redirect(
      "/login?message=Las+invitaciones+no+están+disponibles+en+modo+de+pruebas",
    );
  const actor = await requireActor();
  const token = str(form, "token");
  let slug: string;
  try {
    const password = str(form, "password");
    if (password.length < 12)
      throw new DomainError("Usa una contraseña de al menos 12 caracteres.");
    await previewInvitation(actor.id, token);
    const client = await authClient();
    const { error } = await client.auth.updateUser({ password });
    if (error)
      throw new DomainError(
        "No se pudo guardar la contraseña. Solicita un nuevo enlace.",
      );
    slug = await acceptInvitation(actor.id, token);
    revalidatePath("/", "layout");
  } catch (error) {
    redirect(
      `/invitations/accept?token=${encodeURIComponent(token)}&message=${encodeURIComponent(failure(error))}`,
    );
  }
  redirect(`/${slug}`);
}
export async function loginAction(form: FormData) {
  if (localAuthEnabled()) {
    if (!(await localLogin(str(form, "email"), str(form, "password"))))
      redirect("/login?message=Correo+o+contraseña+incorrectos");
    redirect("/");
  }
  const client = await authClient();
  const { error } = await client.auth.signInWithPassword({
    email: str(form, "email"),
    password: str(form, "password"),
  });
  if (error) redirect("/login?message=Correo+o+contraseña+incorrectos");
  redirect("/");
}
export async function logoutAction() {
  if (localAuthEnabled()) {
    await localLogout();
    redirect("/login");
  }
  const client = await authClient();
  await client.auth.signOut();
  redirect("/login");
}
export async function recoveryAction(form: FormData) {
  if (localAuthEnabled())
    redirect(
      "/login?message=Actualiza+la+contraseña+con+el+comando+de+usuarios+locales",
    );
  const client = await authClient();
  await client.auth.resetPasswordForEmail(str(form, "email"), {
    redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/login/password`,
  });
  redirect(
    "/login?message=Si+la+cuenta+existe,+recibirás+un+correo+para+recuperar+tu+contraseña",
  );
}
export async function passwordAction(form: FormData) {
  if (localAuthEnabled()) redirect("/login");
  const password = str(form, "password");
  if (password.length < 12)
    redirect("/login/password?message=Usa+al+menos+12+caracteres");
  const client = await authClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await client.auth.updateUser({ password });
  if (error)
    redirect("/login/password?message=No+se+pudo+actualizar+la+contraseña");
  const [setup] = await actorTransaction(
    user.id,
    (tx) =>
      tx.$queryRaw<
        { completed: boolean }[]
      >`SELECT erp_private.complete_password_setup() AS completed`,
  );
  if (setup.completed) {
    await client.auth.signOut({ scope: "global" });
    redirect("/login?message=Entra+con+tu+nueva+contraseña");
  }
  redirect("/");
}

export async function accountAction(slug: string, form: FormData) {
  return perform(`/${slug}/cuentas`, (actor) =>
    saveAccount(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}
export async function initializeAccountsAction(slug: string) {
  return perform(`/${slug}/cuentas`, (actor) =>
    initializeOwnerAccounts(actor, slug),
  );
}
export async function cardPaymentAction(slug: string, form: FormData) {
  return perform(`/${slug}/cuentas`, (actor) =>
    payCreditCard(actor, slug, fields(form)),
  );
}
export async function cancelCardPaymentAction(slug: string, form: FormData) {
  return perform(`/${slug}/cuentas`, (actor) =>
    cancelCardPayment(
      actor,
      slug,
      str(form, "payment_id"),
      str(form, "reason"),
    ),
  );
}

export async function supplierAction(slug: string, form: FormData) {
  return perform(`/${slug}/proveedores`, (actor) =>
    saveSupplier(actor, slug, {
      ...fields(form),
      id: str(form, "id") || undefined,
      active: form.has("active"),
    }),
  );
}

export async function settleExpenseAction(slug: string, form: FormData) {
  return perform(`/${slug}/cuentas-por-pagar`, (actor) =>
    settleExpense(actor, slug, fields(form)),
  );
}

export async function distributorAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas`, (actor) =>
    saveDistributor(actor, slug, fields(form)),
  );
}
export async function createStoreAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas`, (actor) =>
    createStore(actor, slug, fields(form)),
  );
}
export async function reassignStoreAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas`, (actor) =>
    reassignStore(actor, slug, fields(form)),
  );
}

export async function inventoryReceiptAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/almacen`, (actor) =>
    receiveInventory(actor, slug, fields(form)),
  );
}

export async function consignmentDeliveryAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/consignacion`, (actor) =>
    deliverConsignment(actor, slug, fields(form)),
  );
}

export async function consignmentTermsAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/consignacion/acuerdos`, (actor) =>
    saveConsignmentTerms(actor, slug, fields(form)),
  );
}

export async function consignmentSaleAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/consignacion`, (actor) =>
    reportConsignmentSale(actor, slug, fields(form)),
  );
}

export async function directStoreSaleAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/consignacion`, (actor) =>
    reportConsignmentSale(actor, slug, fields(form), true),
  );
}

export async function retailSellthroughAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/consignacion`, (actor) =>
    reportRetailSellthrough(actor, slug, fields(form)),
  );
}

export async function storeReceiptAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/cobros`, (actor) =>
    saveStoreReceipt(actor, slug, form),
  );
}

export async function custodyHandoffAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/cobros`, (actor) =>
    saveCustodyHandoff(actor, slug, form),
  );
}

export async function reverseStoreReceiptAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/cobros`, (actor) =>
    reverseStoreReceipt(actor, slug, form),
  );
}

export async function storeAdjustmentAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/movimientos`, (actor) =>
    recordAdjustment(actor, slug, form),
  );
}

export async function resolveStoreLossAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/movimientos`, (actor) =>
    resolveLoss(actor, slug, form),
  );
}

export async function commercialReturnAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/devoluciones`, (actor) =>
    saveCommercialReturn(actor, slug, form),
  );
}
export async function storeCreditAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/devoluciones`, (actor) =>
    saveCreditApplication(actor, slug, form),
  );
}

export async function commissionPaymentAction(slug: string, form: FormData) {
  return perform(`/${slug}/tiendas/comisiones`, (actor) =>
    payCommission(actor, slug, form),
  );
}
