import { downloadUtilityReceipt } from "../lib/utilityReceipt"
import axios from "axios"
import UtilityHub from "../components/UtilityHub"
import { currentUtilityBills, HubBill, utilityStage, utilityShareRemaining } from "../lib/utilityUi"
import { FormEvent, useEffect, useMemo, useRef, useState } from "react"
import TenantWorkspace, { tenantSections, type TenantTab } from "../components/TenantWorkspace"
import TenantOverview, { TenantUpdates, type TenantUpdate } from "../components/TenantOverview"
import TenantRentInvoices from "../components/TenantRentInvoices"
import { formatTenantDate, summarizeTenantInvoice, tenantMoney as money, type TenantInvoice } from "../lib/tenantInvoices"
import { useRouter } from "next/router"
import { tenantAuth } from "../lib/tenantAuth"
import { OWNER_BACKEND_BASE_URL } from "../lib/sharedRules"
import { tenantRoutes } from "../lib/tenantRoutes"
import {
  buildConditionDisplayName,
  CONDITION_ROOMS,
  ConditionRating,
  ConditionStage,
  encodeConditionDescription,
  inferMediaKindFromFile,
  validateConditionMediaFile,
  validateConditionMediaType,
} from "../lib/propertyConditionMedia"
import { compressMediaToLimitIfNeeded } from "../lib/mediaCompressor"
import {
  computeMissingMandatoryKycDocs,
  extractTenantConditionMedia,
  groupTenantConditionByRoom,
  isConditionMediaDocument,
  TenantConditionItem,
} from "../lib/tenantConditionMedia"

export type TenantUtilityAccount = {
  id: string
  rent_id: string
  utility_type: "ELECTRICITY" | "GAS" | "WATER"
  operator_id: string
  operator_name: string
  consumer_number: string
  account_holder_name?: string
  responsibility?: "TENANT_PAYS" | "LANDLORD_PAYS" | "SHARED" | "INFORMATIONAL"
}

export type TenantUtilityBill = {
  id: string
  utility_account_id: string
  rent_id: string
  provider: string
  billing_period?: string
  bill_amount_paise: number
  due_date?: string
  consumer_name?: string
  units_consumed?: number
  status: "UNPAID" | "PAYMENT_PENDING" | "SETTLEMENT_PENDING" | "PAID" | "OVERDUE" | "CANCELLED" | "REVIEW_REQUIRED"
  paid_at?: string
  bill_status?: string
  collection_status?: string
  bbps_status?: string
  provider_txn_id?: string
  bbps_ref_id?: string
  responsibility?: "TENANT_PAYS" | "LANDLORD_PAYS" | "SHARED" | "INFORMATIONAL"
  collected_amount_paise?: number
  tenant_collected_paise?: number
  landlord_collected_paise?: number
  created_at?: string
}

export type TenantUtilityReceipt = {
  id: string
  bill_id: string
  receipt_number: string
  storage_path: string
}

type Dashboard = {
  rentId: string
  tenantId?: string
  tenantName?: string
  tenantEmail: string
  propertyName?: string
  invoices: TenantInvoice[]
  contractualRentPaise?: number | null
  contractualRentPeriod?: string | null
  contractualRentBillable?: boolean | null
  maintenance: any[]
  leases: any[]
  documents: any[]
  notifications: TenantUpdate[]
  deposit?: { originalAmountPaise: number }
  depositEntries: any[]
  utilityAccounts?: TenantUtilityAccount[]
  utilityBills?: TenantUtilityBill[]
  utilityReceipts?: TenantUtilityReceipt[]
}

type Attachment = {
  id: string
  fileName: string
  stage: string
  uploadedBy: string
  url: string
}

type Household = {
  id: string
  rentId: string
  name: string
  relationship: string
  phone?: string
  email?: string
}

type ProfilePayload = {
  profile: {
    fullName: string
    phone?: string
    emergencyContactName?: string
    emergencyContactPhone?: string
  }
  household: Household[]
}

const api = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || OWNER_BACKEND_BASE_URL
axios.defaults.timeout = 90_000

const closedMaintenance = new Set(["RESOLVED", "CLOSED", "CANCELLED"])
const tenancyKey = (account: Dashboard) => account.tenantId || account.rentId
const emptyProfile: ProfilePayload = { profile: { fullName: "" }, household: [] }

const title = (s: string) =>
  s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())

const maintenanceStatusLabel = (status: string) => ({
  ISSUE_REPORTED: "Reported",
  OPEN: "Reported",
  TRIAGED: "Reviewed",
  ACKNOWLEDGED: "Reviewed",
  WORK_ORDER_CREATED: "Work order created",
  VENDOR_ASSIGNED: "Technician assigned",
  ASSIGNED: "Technician assigned",
  SCHEDULED: "Visit scheduled",
  IN_PROGRESS: "Work in progress",
  INSPECTION_PENDING: "Awaiting inspection",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
  REOPENED: "Reopened",
} as Record<string, string>)[status] || title(status)

const maintenanceStage = (status: string) => {
  if (["RESOLVED", "CLOSED"].includes(status)) return 4
  if (["IN_PROGRESS", "INSPECTION_PENDING"].includes(status)) return 3
  if (["WORK_ORDER_CREATED", "VENDOR_ASSIGNED", "ASSIGNED", "SCHEDULED"].includes(status)) return 2
  if (["TRIAGED", "ACKNOWLEDGED"].includes(status)) return 1
  return 0
}

const retryableReadStatuses = new Set([429, 502, 503, 504])

async function authenticatedGet<T = any>(url: string, access: string) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await axios.get<T>(url, { timeout: 90_000, headers: { Authorization: `Bearer ${access}` } })
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      if (attempt === 2 || !status || !retryableReadStatuses.has(status)) throw error
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt))
    }
  }
  throw new Error("Request failed")
}

export default function TenantHome() {
  const router = useRouter()
  const [items, setItems] = useState<Dashboard[]>([])
  const selectedTenancy = typeof router.query.tenancy === "string" ? router.query.tenancy : ""
  const [defaultTenancy, setDefaultTenancy] = useState("")
  const currentTab = router.query.tab
  const tab: TenantTab = typeof currentTab === "string" && Object.prototype.hasOwnProperty.call(tenantSections, currentTab)
    ? currentTab as TenantTab
    : "home"

  function navigateTab(next: TenantTab) {
    if (next === tab) return
    setMessage("")
    setError("")
    void router.push({ pathname: "/tenant", query: { ...router.query, tab: next } }, undefined, { shallow: true })
  }

  const [refreshing, setRefreshing] = useState(false)
  async function refreshDashboard() {
    setRefreshing(true)
    try { await load() } finally { setRefreshing(false) }
  }
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState("")
  const [profileError, setProfileError] = useState(false)
  const latestLoad = useRef(0)
  const [busy, setBusy] = useState(false)

  const [issue, setIssue] = useState({ title: "", description: "", category: "PLUMBING", priority: "MEDIUM" })
  const [photo, setPhoto] = useState<File | null>(null)
  const maintenanceRequestId = useRef<string | null>(null)
  const maintenanceFileInput = useRef<HTMLInputElement>(null)
  const [vault, setVault] = useState({ title: "", category: "OTHER" })
  const [vaultFile, setVaultFile] = useState<File | null>(null)
  const [message, setMessage] = useState("")
  const [progress, setProgress] = useState(0)
  const [attachments, setAttachments] = useState<Record<string, Attachment[]>>({})
  const [profile, setProfile] = useState(emptyProfile)
  const [documentQuery, setDocumentQuery] = useState("")
  const [documentFilter, setDocumentFilter] = useState<"all" | "shared" | "uploaded">("all")
  const [maintenanceFilter, setMaintenanceFilter] = useState<"active" | "closed" | "all">("all")
  const [member, setMember] = useState({ name: "", relationship: "OTHER", phone: "", email: "" })
  const [conditionStage, setConditionStage] = useState<ConditionStage>("BEFORE_RENT")
  const [conditionRoom, setConditionRoom] = useState<string>(CONDITION_ROOMS[0])
  const [conditionRating, setConditionRating] = useState<ConditionRating>("GOOD")
  const [conditionTitle, setConditionTitle] = useState("")
  const [conditionNotes, setConditionNotes] = useState("")
  const [conditionFile, setConditionFile] = useState<File | null>(null)
  const [conditionViewMode, setConditionViewMode] = useState<"compare" | "timeline">("compare")
  const [conditionStageFilter, setConditionStageFilter] = useState<"ALL" | ConditionStage>("ALL")
  const [conditionRoomFilter, setConditionRoomFilter] = useState<string>("ALL")
  const [conditionSearch, setConditionSearch] = useState("")
  const [compressionProgress, setCompressionProgress] = useState<number | null>(null)
  const [mediaLightbox, setMediaLightbox] = useState<{ item: TenantConditionItem; url: string; tenancy: string } | null>(null)

  async function token() {
    if (!tenantAuth) return undefined
    return (await tenantAuth.auth.getSession()).data.session?.access_token
  }

  async function load() {
    const request = ++latestLoad.current
    try {
      const access = await token()
      if (request !== latestLoad.current) return
      if (!access) {
        void router.replace("/login")
        return
      }
      const [dashboard, accountProfile] = await Promise.all([
        authenticatedGet<{ accounts: Dashboard[] }>(`${api}${tenantRoutes.dashboard}`, access),
        authenticatedGet<ProfilePayload>(`${api}${tenantRoutes.profile}`, access).catch(() => null),
      ])
      if (request !== latestLoad.current) return
      const accounts = dashboard.data.accounts
      setItems(accounts)
      setDefaultTenancy((current) => accounts.some((account) => tenancyKey(account) === current)
        ? current
        : accounts[0] ? tenancyKey(accounts[0]) : "")
      if (accountProfile) setProfile(accountProfile.data)
      setProfileError(!accountProfile)
      setDashboardError("")
    } catch (cause) {
      if (request !== latestLoad.current) return
      if (axios.isAxiosError(cause) && cause.response?.status === 401) {
        await tenantAuth?.auth.signOut()
        void router.replace("/login")
        return
      }
      setDashboardError("Could not refresh this tenancy. Try again in a moment.")
    } finally {
      if (request === latestLoad.current) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    return () => { latestLoad.current += 1 }
  }, [])

  const d = items.find((item) => selectedTenancy && (tenancyKey(item) === selectedTenancy || item.rentId === selectedTenancy))
    || items.find((item) => tenancyKey(item) === defaultTenancy)
    || items[0]
  const currentTenancy = d ? tenancyKey(d) : ""

  useEffect(() => {
    setIssue({ title: "", description: "", category: "PLUMBING", priority: "MEDIUM" })
    setPhoto(null)
    maintenanceRequestId.current = null
    setAttachments({})
    setVault({ title: "", category: "OTHER" })
    setVaultFile(null)
    setMember({ name: "", relationship: "OTHER", phone: "", email: "" })
    setConditionStage("BEFORE_RENT")
    setConditionRoom(CONDITION_ROOMS[0])
    setConditionRating("GOOD")
    setConditionTitle("")
    setConditionNotes("")
    setConditionFile(null)
    setConditionSearch("")
    setConditionRoomFilter("ALL")
    setConditionStageFilter("ALL")
    setMediaLightbox(null)
    setDocumentQuery("")
    setDocumentFilter("all")
    setMaintenanceFilter("all")
    setError("")
    setMessage("")
  }, [currentTenancy])

  const openBills = (d?.invoices || []).filter((invoice) => summarizeTenantInvoice(invoice).open)
  const openRentPaise = openBills.reduce((sum, invoice) => sum + summarizeTenantInvoice(invoice).balance, 0)
  const updates = [...(d?.notifications || [])].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
  const maintenance = d?.maintenance || []
  const activeRequests = maintenance.filter((request) => !closedMaintenance.has(request.status)).length
  const visibleRequests = maintenance.filter((request) => maintenanceFilter === "all" ||
    closedMaintenance.has(request.status) === (maintenanceFilter === "closed"))

  const dueUtilities = currentUtilityBills(d?.utilityBills || []).flatMap((bill) => {
    if (utilityStage(bill) !== "due") return []
    const account = d?.utilityAccounts?.find((item) => item.id === bill.utility_account_id)
    const responsibility = bill.responsibility || account?.responsibility || "TENANT_PAYS"
    if (!["TENANT_PAYS", "SHARED"].includes(responsibility)) return []
    const share = utilityShareRemaining(bill, responsibility, "TENANT")
    return share > 0 ? [{ id: bill.id, name: account?.operator_name || "Utility bill", dueDate: bill.due_date, share }] : []
  })

  const conditionItems = useMemo(() => extractTenantConditionMedia(d?.documents || []), [d?.documents])
  const filteredConditionItems = useMemo(() => {
    const q = conditionSearch.trim().toLowerCase()
    return conditionItems.filter((item) => {
      if (conditionStageFilter !== "ALL" && item.stage !== conditionStageFilter) return false
      if (conditionRoomFilter !== "ALL" && item.room !== conditionRoomFilter) return false
      if (q) {
        const hay = `${item.title} ${item.room} ${item.notes} ${item.sourceDoc.fileName}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [conditionItems, conditionStageFilter, conditionRoomFilter, conditionSearch])
  const groupedConditionRooms = useMemo(() => groupTenantConditionByRoom(filteredConditionItems), [filteredConditionItems])
  const regularDocuments = useMemo(
    () => (d?.documents || []).filter((doc) => !isConditionMediaDocument(doc)),
    [d?.documents]
  )
  const missingMandatoryKyc = useMemo(
    () => computeMissingMandatoryKycDocs(regularDocuments),
    [regularDocuments]
  )

  const documentSearch = documentQuery.trim().toLowerCase()
  const visibleDocuments = regularDocuments.filter((doc) => {
    if (documentFilter !== "all" && (doc.uploadedBy === "TENANT") !== (documentFilter === "uploaded")) return false
    return `${doc.title || ""} ${doc.fileName || ""} ${doc.category || ""}`.toLowerCase().includes(documentSearch)
  })

  function selectTenancy(key: string) {
    void router.push({ pathname: "/tenant", query: { ...router.query, tenancy: key } }, undefined, { shallow: true, scroll: false })
  }

  async function logout() {
    await tenantAuth?.auth.signOut()
    router.replace("/login")
  }

  async function logoutEverywhere() {
    if (!confirm("Sign out of Rentomatic on every device?")) return
    await tenantAuth?.auth.signOut({ scope: "global" })
    router.replace("/login")
  }

  async function report(e: FormEvent) {
    e.preventDefault()
    if (!d || busy) return
    if (photo && (photo.size > 8 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(photo.type))) {
      setError("Choose a JPG, PNG, or WebP photo up to 8 MB.")
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const access = await token()
      if (!access) throw new Error("Please sign in again.")
      maintenanceRequestId.current ||= crypto.randomUUID()
      let photoBase64: string | undefined
      if (photo) photoBase64 = await fileData(photo)
      await axios.post(
        `${api}${tenantRoutes.maintenance}`,
        { rentId: d.rentId, ...issue, requestId: maintenanceRequestId.current, photoBase64, photoFileName: photo?.name, photoMimeType: photo?.type },
        { headers: { Authorization: `Bearer ${access}` } }
      )
      setIssue({ title: "", description: "", category: "PLUMBING", priority: "MEDIUM" })
      setPhoto(null)
      if (maintenanceFileInput.current) maintenanceFileInput.current.value = ""
      maintenanceRequestId.current = null
      setMessage("Maintenance request submitted. Your property manager can now review it.")
      await load()
    } catch (e) {
      setError(axios.isAxiosError(e) ? String(e.response?.data?.message || e.message) : "Could not submit request")
    } finally {
      setBusy(false)
    }
  }

  async function uploadConditionMedia(e: FormEvent) {
    e.preventDefault()
    if (!d || !conditionFile) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const typeError = validateConditionMediaType(conditionFile)
      if (typeError) throw new Error(typeError)

      let uploadFile = conditionFile
      if (uploadFile.size > 50 * 1024 * 1024) {
        setCompressionProgress(5)
        const compressed = await compressMediaToLimitIfNeeded(uploadFile, (pct) => setCompressionProgress(pct))
        uploadFile = compressed.file
        setCompressionProgress(null)
      }

      const sizeError = validateConditionMediaFile(uploadFile)
      if (sizeError) throw new Error(sizeError)

      const access = await token()
      if (!access) throw new Error("Session expired")
      const mediaKind = inferMediaKindFromFile(uploadFile)
      const displayTitle = buildConditionDisplayName(conditionStage, conditionRoom, conditionTitle)
      const description = encodeConditionDescription({
        stage: conditionStage,
        room: conditionRoom,
        rating: conditionRating,
        mediaKind,
        notes: conditionNotes,
      })
      setProgress(20)
      await axios.post(
        `${api}${tenantRoutes.documents}`,
        {
          rentId: d.rentId,
          title: displayTitle,
          description,
          category: "OTHER",
          fileName: uploadFile.name,
          mimeType: uploadFile.type || (mediaKind === "VIDEO" ? "video/mp4" : "image/jpeg"),
          documentBase64: await fileData(uploadFile),
          tenantVisible: true,
        },
        {
          headers: { Authorization: `Bearer ${access}` },
          onUploadProgress: (ev) => ev.total && setProgress(20 + Math.round((ev.loaded / ev.total) * 80)),
        }
      )
      setConditionTitle("")
      setConditionNotes("")
      setConditionFile(null)
      setProgress(100)
      setMessage("Handover photo/video uploaded and shared with your property manager.")
      await load()
    } catch (err) {
      setError(axios.isAxiosError(err) ? String(err.response?.data?.message || err.message) : err instanceof Error ? err.message : "Could not upload media")
    } finally {
      setCompressionProgress(null)
      setBusy(false)
      setTimeout(() => setProgress(0), 800)
    }
  }

  async function previewConditionMedia(item: TenantConditionItem) {
    try {
      const access = await token()
      if (!access) throw new Error("Session expired")
      const r = await authenticatedGet(`${api}${tenantRoutes.document(item.doc.id)}`, access)
      setMediaLightbox({ item, url: r.data.url, tenancy: currentTenancy })
    } catch {
      setError("Could not load media preview. Please retry.")
    }
  }

  async function downloadConditionMedia(item: TenantConditionItem) {
    try {
      const access = await token()
      if (!access) throw new Error("Session expired")
      const r = await authenticatedGet(`${api}${tenantRoutes.document(item.doc.id)}`, access)
      const a = document.createElement("a")
      a.href = r.data.url
      a.download = item.sourceDoc.fileName || item.title
      a.target = "_blank"
      a.rel = "noreferrer"
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch {
      setError("Could not download media. Please retry.")
    }
  }

  async function replaceConditionMedia(item: TenantConditionItem, file: File | null) {
    if (!file) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const typeError = validateConditionMediaType(file)
      if (typeError) throw new Error(typeError)
      let uploadFile = file
      if (uploadFile.size > 50 * 1024 * 1024) {
        setCompressionProgress(5)
        const compressed = await compressMediaToLimitIfNeeded(uploadFile, (pct) => setCompressionProgress(pct))
        uploadFile = compressed.file
        setCompressionProgress(null)
      }
      const sizeError = validateConditionMediaFile(uploadFile)
      if (sizeError) throw new Error(sizeError)
      const access = await token()
      if (!access) throw new Error("Session expired")
      setProgress(10)
      await axios.post(
        `${api}${tenantRoutes.documentReplace(item.doc.id)}`,
        { fileName: uploadFile.name, mimeType: uploadFile.type, documentBase64: await fileData(uploadFile) },
        {
          headers: { Authorization: `Bearer ${access}` },
          onUploadProgress: (ev) => ev.total && setProgress(Math.round((ev.loaded / ev.total) * 100)),
        }
      )
      setMessage("Handover media replaced.")
      await load()
    } catch (err) {
      setError(axios.isAxiosError(err) ? String(err.response?.data?.message || err.message) : err instanceof Error ? err.message : "Replacement failed")
    } finally {
      setCompressionProgress(null)
      setBusy(false)
      setTimeout(() => setProgress(0), 800)
    }
  }

  async function openDoc(id: string) {
    try {
      const access = await token()
      if (!access) throw new Error("Session expired")
      const r = await authenticatedGet(`${api}${tenantRoutes.document(id)}`, access)
      window.open(r.data.url, "_blank", "noopener,noreferrer")
    } catch {
      setError("Could not open this document. Please retry.")
    }
  }

  async function loadAttachments(id: string) {
    const access = await token()
    if (!access) return
    try {
      const r = await authenticatedGet(`${api}${tenantRoutes.maintenanceAttachments(id)}`, access)
      setAttachments((x) => ({ ...x, [id]: r.data }))
    } catch {
      setError("Could not load maintenance photos. Please retry.")
    }
  }

  async function uploadDoc(e: FormEvent) {
    e.preventDefault()
    if (!d || !vaultFile) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(vaultFile.type))
        throw new Error("Choose a PDF, JPG, PNG or WebP file.")
      if (vaultFile.size > 10 * 1024 * 1024) throw new Error("File must be 10 MB or smaller.")
      const access = await token()
      setProgress(20)
      await axios.post(
        `${api}${tenantRoutes.documents}`,
        {
          rentId: d.rentId,
          title: vault.title,
          category: vault.category,
          fileName: vaultFile.name,
          mimeType: vaultFile.type,
          documentBase64: await fileData(vaultFile),
          tenantVisible: true,
        },
        {
          headers: { Authorization: `Bearer ${access}` },
          onUploadProgress: (e) => e.total && setProgress(20 + Math.round((e.loaded / e.total) * 80)),
        }
      )
      setVault({ title: "", category: "OTHER" })
      setVaultFile(null)
      setProgress(100)
      setMessage("Document uploaded securely and shared with your property manager.")
      await load()
    } catch (e) {
      setError(axios.isAxiosError(e) ? String(e.response?.data?.message || e.message) : e instanceof Error ? e.message : "Could not upload document")
    } finally {
      setBusy(false)
      setTimeout(() => setProgress(0), 800)
    }
  }

  async function replaceDoc(id: string, file: File | null) {
    if (!file) return
    setBusy(true)
    try {
      if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024)
        throw new Error("Choose a PDF or image up to 10 MB.")
      const access = await token()
      setProgress(5)
      await axios.post(
        `${api}${tenantRoutes.documentReplace(id)}`,
        { fileName: file.name, mimeType: file.type, documentBase64: await fileData(file) },
        {
          headers: { Authorization: `Bearer ${access}` },
          onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
        }
      )
      setMessage("Document replaced. Its revision history was preserved.")
      await load()
    } catch (e) {
      setError(axios.isAxiosError(e) ? String(e.response?.data?.message || e.message) : e instanceof Error ? e.message : "Replacement failed")
    } finally {
      setBusy(false)
      setTimeout(() => setProgress(0), 800)
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    const access = await token()
    if (!access) return
    setBusy(true)
    try {
      await axios.post(`${api}${tenantRoutes.profile}`, profile.profile, { headers: { Authorization: `Bearer ${access}` } })
      setMessage("Profile saved.")
      await load()
    } catch (e) {
      setError(axios.isAxiosError(e) ? String(e.response?.data?.message || e.message) : "Could not save profile")
    } finally {
      setBusy(false)
    }
  }

  async function addMember(e: FormEvent) {
    e.preventDefault()
    if (!d) return
    const access = await token()
    if (!access) return
    setBusy(true)
    try {
      await axios.post(`${api}${tenantRoutes.household}`, { ...member, rentId: d.rentId }, { headers: { Authorization: `Bearer ${access}` } })
      setMember({ name: "", relationship: "OTHER", phone: "", email: "" })
      setMessage("Household member added.")
      await load()
    } catch (e) {
      setError(axios.isAxiosError(e) ? String(e.response?.data?.message || e.message) : "Could not add member")
    } finally {
      setBusy(false)
    }
  }

  async function changeTenancyRecord(
    submit: (access: string) => Promise<unknown>,
    confirmation: string,
    failure: string,
  ) {
    if (busy) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const access = await token()
      if (!access) throw new Error("Please sign in again.")
      await submit(access)
      setMessage(confirmation)
      await load()
    } catch (cause) {
      const detail = axios.isAxiosError(cause) ? cause.response?.data?.message : null
      setError(typeof detail === "string" && detail ? detail : failure)
    } finally {
      setBusy(false)
    }
  }

  async function removeMember(id: string) {
    if (!confirm("Remove this household member?")) return
    await changeTenancyRecord(
      (access) => axios.delete(`${api}${tenantRoutes.householdMember(id)}`, { headers: { Authorization: `Bearer ${access}` } }),
      "Household member removed.",
      "Could not remove this member. Try again.",
    )
  }

  async function reopen(id: string) {
    const reason = prompt("Tell your property manager why this needs more work")?.trim()
    if (!reason) return
    await changeTenancyRecord(
      (access) => axios.post(`${api}${tenantRoutes.maintenanceReopen(id)}`, { reason }, { headers: { Authorization: `Bearer ${access}` } }),
      "Request reopened and your property manager was notified.",
      "Could not reopen this request. Try again.",
    )
  }

  async function cancelMaintenance(id: string) {
    if (!confirm("Cancel this maintenance request? It will remain in your history.")) return
    await changeTenancyRecord(
      (access) => axios.post(`${api}${tenantRoutes.maintenanceCancel(id)}`, {}, { headers: { Authorization: `Bearer ${access}` } }),
      "Maintenance request cancelled.",
      "Could not cancel this request. Try again.",
    )
  }

  async function acknowledgeLease(id: string) {
    const note = prompt("Optional acknowledgement note")
    if (note === null) return
    await changeTenancyRecord(
      (access) => axios.post(`${api}${tenantRoutes.leaseAcknowledge(id)}`, { note: note.trim() || undefined }, { headers: { Authorization: `Bearer ${access}` } }),
      "Lease acknowledged.",
      "Could not acknowledge this lease. Try again.",
    )
  }

  async function openLease(id: string) {
    try {
      const access = await token()
      if (!access) throw new Error("Session expired")
      const r = await authenticatedGet(`${api}${tenantRoutes.leaseDownload(id)}`, access)
      window.open(r.data.url, "_blank", "noopener,noreferrer")
    } catch {
      setError("Could not open the lease. Please retry.")
    }
  }

  if (loading) return <Message text="Opening your tenant portal…" />
  if (!d)
    return (
      <Message
        text={dashboardError || "This email isn’t linked to a tenancy yet. Ask your property manager to invite this address."}
        actions={<>
          <button type="button" className="btn-primary" onClick={refreshDashboard} disabled={refreshing}>{refreshing ? "Checking…" : "Check again"}</button>
          <button type="button" className="btn-secondary" onClick={logout}>Sign out</button>
        </>}
      />
    )

  const balance =
    (d.deposit?.originalAmountPaise || 0) +
    d.depositEntries.filter((x) => x.entryType === "ADJUSTMENT_CREDIT").reduce((s, x) => s + x.amountPaise, 0) -
    d.depositEntries.filter((x) => ["DEDUCTION", "REFUND", "ADJUSTMENT_DEBIT"].includes(x.entryType)).reduce((s, x) => s + x.amountPaise, 0)

  return (
    <TenantWorkspace tab={tab} navigate={navigateTab} tenantName={d.tenantName} tenancy={currentTenancy}
      tenancies={items.map((account) => ({
        key: tenancyKey(account),
        label: [account.propertyName, account.tenantId].filter(Boolean).join(" · ") || account.rentId,
      }))}
      selectTenancy={selectTenancy} refresh={refreshDashboard} busy={busy} refreshing={refreshing}
    >
      {(error || dashboardError) && (
        <p role="alert" className="mb-4 rounded-xl border border-[#f8c8c2] bg-[#fee4e1] p-4 text-sm font-medium text-[#9b2a1a]">
          {error || dashboardError}
        </p>
      )}
      {message && (
        <p role="status" className="mb-4 rounded-xl border border-[#b0e5d8] bg-[#e2f5ed] p-4 text-sm font-medium text-[#096352]">
          {message}
        </p>
      )}

      <div key={currentTenancy}>
          {tab === "home" && (
            <TenantOverview invoices={openBills} rentBalance={openRentPaise} utilities={dueUtilities} openRequests={activeRequests}
              securityDeposit={d.deposit ? balance : null} documents={regularDocuments.length} updates={updates} navigate={navigateTab}
            />
          )}

          {tab === "bills" && (
            <div className="space-y-3">
              {d.contractualRentPaise != null && (
                <p className="text-sm text-slate-600">
                  {d.contractualRentBillable === false
                    ? `No contractual installment due for ${d.contractualRentPeriod}`
                    : `Contractual rent for ${d.contractualRentPeriod} · ${money(d.contractualRentPaise)}`}
                </p>
              )}
              <TenantRentInvoices invoices={d.invoices} />
            </div>
          )}

          {tab === "utilities" && (
            <UtilityHub key={d.rentId} accounts={d.utilityAccounts || []} bills={d.utilityBills || []}
              loading={refreshing}
              portalRole="TENANT"
              canPay={(bill, account, payerRole) => payerRole === "TENANT" && ["TENANT_PAYS", "SHARED"].includes(bill.responsibility || account?.responsibility || "TENANT_PAYS")}
              onRefresh={refreshDashboard}
              onPay={async (bill: HubBill) => {
                if (!["due", "checking"].includes(utilityStage(bill))) throw new Error("This bill is not ready for a new payment. Refresh its status.")
                const access = await token()
                if (!access) throw new Error("Please sign in again.")
                try {
                  const res = await axios.post(`${api}/tenant/utility-bills/${encodeURIComponent(bill.id)}/payment-order`, {}, { headers: { Authorization: `Bearer ${access}` } })
                  if (res.data?.paymentUrl) {
                    const url = new URL(res.data.paymentUrl, window.location.origin)
                    if (url.protocol !== "https:" && url.origin !== window.location.origin) throw new Error("Invalid checkout link.")
                    window.location.assign(url.toString())
                  } else throw new Error(res.data?.message || "Checkout could not be prepared.")
                } catch (e) {
                  if (axios.isAxiosError(e) && e.response?.data?.refreshRequired) await load()
                  throw new Error(axios.isAxiosError(e) ? String(e.response?.data?.message || "Checkout could not be prepared. Please try again.") : e instanceof Error ? e.message : "Checkout unavailable.")
                }
              }}
              onReceipt={async bill => {
                const access = await token()
                if (!access) throw new Error("Please sign in again.")
                await downloadUtilityReceipt(`${api}/utility/receipts/${encodeURIComponent(bill.id)}/download`, access, bill.id)
              }}
            />
          )}

          {tab === "maintenance" && (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
              <Card title="Report an issue">
                <p className="mb-4 rounded-xl border border-[#c7d7f5] bg-[#f0f6ff] px-4 py-3 text-xs leading-5 text-[#33415c]">
                  Requests, photos and status updates are shared with your property manager in the same maintenance record.
                </p>
                <form onSubmit={report} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-[#60708d]">Category</label>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {[
                        { id: "PLUMBING", label: "🚰 Plumbing" },
                        { id: "ELECTRICAL", label: "⚡ Electrical" },
                        { id: "HVAC", label: "❄️ AC / HVAC" },
                        { id: "APPLIANCE", label: "📺 Appliance" },
                        { id: "CARPENTRY", label: "🚪 Carpentry" },
                        { id: "PAINTING", label: "🎨 Painting" },
                        { id: "CLEANING", label: "🧹 Cleaning" },
                        { id: "OTHER", label: "🛠️ Other" },
                      ].map((cat) => (
                        <button
                          type="button"
                          key={cat.id}
                          onClick={() => setIssue({ ...issue, category: cat.id })}
                          className={`rounded-xl py-2 px-1 text-center text-xs font-bold transition ${
                            issue.category === cat.id
                              ? "bg-[#1f6ad8] text-white shadow-sm"
                              : "bg-[#f1f5fa] text-[#182133] hover:bg-[#e2eaf5]"
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#60708d]">What needs attention?</label>
                    <input
                      required
                      className="input mt-1"
                      placeholder="e.g. Tap leaking in master bathroom"
                      value={issue.title}
                      onChange={(e) => setIssue({ ...issue, title: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#60708d]">Detailed Description</label>
                    <textarea
                      required
                      rows={3}
                      className="input mt-1"
                      placeholder="Describe the issue, exact location, or preferred technician visit timing..."
                      value={issue.description}
                      onChange={(e) => setIssue({ ...issue, description: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#60708d]">Urgency / Priority</label>
                    <div className="mt-1.5 grid grid-cols-4 gap-2">
                      {[
                        { id: "LOW", label: "Low", color: "bg-emerald-50 text-emerald-800 border-emerald-200" },
                        { id: "MEDIUM", label: "Medium", color: "bg-blue-50 text-blue-800 border-blue-200" },
                        { id: "HIGH", label: "High", color: "bg-amber-50 text-amber-800 border-amber-200" },
                        { id: "URGENT", label: "Urgent", color: "bg-red-50 text-red-800 border-red-200" },
                      ].map((pri) => (
                        <button
                          type="button"
                          key={pri.id}
                          onClick={() => setIssue({ ...issue, priority: pri.id })}
                          className={`rounded-xl border py-2 text-center text-xs font-bold transition ${
                            issue.priority === pri.id
                              ? `${pri.color} ring-2 ring-[#1f6ad8]`
                              : "border-[#dbe4f0] bg-white text-[#60708d] hover:bg-slate-50"
                          }`}
                        >
                          {pri.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#60708d]">Photo Attachment (Optional)</label>
                    <input
                      ref={maintenanceFileInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="input mt-1 file:mr-3 file:rounded-lg file:border-0 file:bg-[#dde7ff] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#1a42a5]"
                      onChange={(e) => setPhoto(e.target.files?.[0] || null)}
                    />
                    {photo && (
                      <div className="mt-2 flex items-center justify-between rounded-xl bg-blue-50/60 p-2 text-xs font-semibold text-[#1a42a5]">
                        <span>📷 {photo.name}</span>
                        <button type="button" onClick={() => setPhoto(null)} className="text-red-600 hover:text-red-800">
                          Remove
                        </button>
                      </div>
                    )}
                  </div>

                  <button disabled={busy} className="btn-primary w-full py-3 text-sm font-bold shadow-md">
                    {busy ? "Submitting Request…" : "Submit Maintenance Request"}
                  </button>
                </form>
              </Card>

              <Card title="Maintenance requests">
                {maintenance.length > 0 && (
                  <label className="mb-4 block text-sm font-semibold text-[#33415c]">
                    Request status
                    <select className="input mt-1.5" value={maintenanceFilter} onChange={(event) => setMaintenanceFilter(event.target.value as typeof maintenanceFilter)}>
                      <option value="all">All requests ({maintenance.length})</option>
                      <option value="active">Active ({activeRequests})</option>
                      <option value="closed">Closed ({maintenance.length - activeRequests})</option>
                    </select>
                  </label>
                )}
                {visibleRequests.length ? (
                  <div className="space-y-4">
                    {visibleRequests.map((x) => {
                      const isClosed = ["RESOLVED", "CLOSED"].includes(x.status)
                      const isCancelled = x.status === "CANCELLED"
                      const canCancel = ["ISSUE_REPORTED", "OPEN", "TRIAGED", "REOPENED"].includes(x.status)
                      const isProgress = ["TRIAGED", "ACKNOWLEDGED", "WORK_ORDER_CREATED", "VENDOR_ASSIGNED", "IN_PROGRESS", "INSPECTION_PENDING", "SCHEDULED", "ASSIGNED", "REOPENED"].includes(x.status)
                      const stage = maintenanceStage(x.status)

                      return (
                        <div key={x.id} className="rounded-2xl border border-[#dbe4f0] bg-white p-4 shadow-sm transition hover:border-[#b4cbef]">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700">
                                  {x.category ? `${x.category}` : "REPAIR"}
                                </span>
                                <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  x.priority === "URGENT"
                                    ? "bg-red-100 text-red-800"
                                    : x.priority === "HIGH"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                                }`}>
                                  {x.priority || "MEDIUM"}
                                </span>
                              </div>
                              <h4 className="mt-1.5 text-sm font-bold text-[#182133]">{x.title}</h4>
                            </div>

                            <span
                              className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                                isClosed
                                  ? "bg-emerald-100 text-emerald-800"
                                  : isCancelled
                                  ? "bg-slate-100 text-slate-700"
                                  : isProgress
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-blue-100 text-blue-800"
                              }`}
                            >
                              {maintenanceStatusLabel(x.status || "ISSUE_REPORTED")}
                            </span>
                          </div>

                          <p className="mt-2 text-xs text-[#60708d]">{x.description}</p>

                          <div className="mt-3 grid grid-cols-5 gap-1" aria-label={`Maintenance progress: ${maintenanceStatusLabel(x.status)}`}>
                            {["Reported", "Reviewed", "Assigned", "Repair", "Done"].map((label, index) => (
                              <div key={label} className="min-w-0 text-center">
                                <div className={`h-1.5 rounded-full ${index <= stage ? "bg-[#2151c5]" : "bg-[#dbe4f0]"}`} />
                                <span className={`mt-1 block truncate text-[9px] font-semibold ${index <= stage ? "text-[#1a42a5]" : "text-[#8491a6]"}`}>{label}</span>
                              </div>
                            ))}
                          </div>

                          <div className="mt-3 border-l-2 border-[#1f6ad8] pl-3 text-xs space-y-1.5 text-[#60708d]">
                            <p>
                              <strong className="text-[#182133]">Reported:</strong>{" "}
                              {x.createdAt ? new Date(x.createdAt).toLocaleString() : "Recently"}
                            </p>
                            {x.assigneeName && (
                              <div className="rounded-xl bg-blue-50/80 p-2 text-xs text-[#1a42a5] flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <span className="font-bold">🔧 Assigned Technician:</span> {x.assigneeName}
                                  {x.assigneeContact ? ` · ${x.assigneeContact}` : ""}
                                </div>
                                {x.assigneeContact && (
                                  <div className="flex gap-1.5">
                                    <a
                                      href={`https://wa.me/${x.assigneeContact.replace(/[^0-9]/g, "")}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700"
                                    >
                                      WhatsApp
                                    </a>
                                    <a
                                      href={`tel:${x.assigneeContact}`}
                                      className="rounded-lg border border-[#ccd5e4] bg-white px-2 py-0.5 text-[10px] font-bold text-[#182133] hover:bg-slate-50"
                                    >
                                      Call
                                    </a>
                                  </div>
                                )}
                              </div>
                            )}
                            {x.appointmentAt && (
                              <p className="text-indigo-900 font-medium">
                                📅 <strong>Technician Visit:</strong> {new Date(x.appointmentAt).toLocaleString()}
                              </p>
                            )}
                            {x.ownerNote && (
                              <p className="text-blue-900 font-medium">
                                💬 <strong>Manager note:</strong> {x.ownerNote}
                              </p>
                            )}
                            {x.resolvedAt && (
                              <p className="text-emerald-700 font-bold">
                                ✓ <strong>Resolved:</strong> {new Date(x.resolvedAt).toLocaleString()}
                              </p>
                            )}
                          </div>

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0f4f9] pt-3">
                            <button
                              onClick={() => loadAttachments(x.id)}
                              className="rounded-xl border border-[#dbe4f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#182133] hover:bg-[#f4f7fb]"
                            >
                              📷 {attachments[x.id] ? "Hide Photos" : "Show Photos"}
                            </button>

                            {isClosed && (
                              <button
                                disabled={busy}
                                onClick={() => reopen(x.id)}
                                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                              >
                                Reopen Request
                              </button>
                            )}
                            {canCancel && (
                              <button
                                disabled={busy}
                                onClick={() => cancelMaintenance(x.id)}
                                className="rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50"
                              >
                                Cancel request
                              </button>
                            )}
                          </div>

                          {attachments[x.id] && (
                            <div className="mt-3 grid grid-cols-2 gap-3">
                              {attachments[x.id].map((p) => (
                                <a
                                  key={p.id}
                                  href={p.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="overflow-hidden rounded-xl border border-[#dbe4f0] bg-white shadow-sm"
                                >
                                  <img src={p.url} alt={`${p.stage} maintenance`} className="h-28 w-full object-cover" />
                                  <span className="block p-1.5 text-[11px] font-bold text-[#182133]">
                                    {title(p.stage)} photo
                                  </span>
                                </a>
                              ))}
                              {!attachments[x.id].length && <p className="col-span-2 text-xs text-[#60708d]">No photos added yet.</p>}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <Empty text={maintenance.length ? "No requests match this status." : "No maintenance requests yet. Report an issue anytime."} />
                )}
              </Card>
            </div>
          )}

          {tab === "inspections" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-[#ccd5e4] bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#60708d]">Before Move-In</span>
                  <p className="mt-1 text-2xl font-extrabold text-[#182133]">
                    {conditionItems.filter((i) => i.stage === "BEFORE_RENT").length}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#ccd5e4] bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#60708d]">After Move-Out</span>
                  <p className="mt-1 text-2xl font-extrabold text-[#182133]">
                    {conditionItems.filter((i) => i.stage === "AFTER_RENT").length}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#ccd5e4] bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#60708d]">Photos</span>
                  <p className="mt-1 text-2xl font-extrabold text-[#182133]">
                    {conditionItems.filter((i) => i.mediaKind === "PHOTO").length}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#ccd5e4] bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#60708d]">Videos</span>
                  <p className="mt-1 text-2xl font-extrabold text-[#182133]">
                    {conditionItems.filter((i) => i.mediaKind === "VIDEO").length}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
                <Card title="Upload Handover Media">
                  <p className="mb-4 rounded-xl border border-[#c7d7f5] bg-[#f0f6ff] px-4 py-3 text-xs leading-5 text-[#33415c]">
                    Upload move-in or move-out photos &amp; videos. Files over 50 MB are compressed automatically in your browser.
                  </p>
                  {compressionProgress !== null && (
                    <div className="mb-4">
                      <div className="mb-1 flex justify-between text-xs font-semibold text-[#182133]">
                        <span>Compressing media…</span>
                        <span>{compressionProgress}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#e7eef8]">
                        <div className="h-full bg-[#1f6ad8] transition-all" style={{ width: `${compressionProgress}%` }} />
                      </div>
                    </div>
                  )}
                  {progress > 0 && (
                    <div className="mb-4">
                      <div className="mb-1 flex justify-between text-xs font-semibold text-[#182133]">
                        <span>Uploading…</span>
                        <span>{progress}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#e7eef8]">
                        <div className="h-full bg-[#2151c5] transition-all" style={{ width: `${progress}%` }} />
                      </div>
                    </div>
                  )}
                  <form onSubmit={uploadConditionMedia} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-[#60708d]">Handover Stage</label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        {([
                          { id: "BEFORE_RENT", label: "Before Move-In" },
                          { id: "AFTER_RENT", label: "After Move-Out" },
                        ] as const).map((s) => (
                          <button
                            type="button"
                            key={s.id}
                            onClick={() => setConditionStage(s.id)}
                            className={`rounded-xl py-2 text-xs font-bold transition ${
                              conditionStage === s.id
                                ? "bg-[#1f6ad8] text-white shadow-sm"
                                : "bg-[#f1f5fa] text-[#182133] hover:bg-[#e2eaf5]"
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="block text-xs font-bold text-[#60708d]">
                      Room / Area
                      <select
                        className="input mt-1"
                        value={conditionRoom}
                        onChange={(e) => setConditionRoom(e.target.value)}
                      >
                        {CONDITION_ROOMS.map((room) => (
                          <option key={room} value={room}>
                            {room}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-xs font-bold text-[#60708d]">
                      Condition Rating
                      <select
                        className="input mt-1"
                        value={conditionRating}
                        onChange={(e) => setConditionRating(e.target.value as ConditionRating)}
                      >
                        <option value="EXCELLENT">Excellent</option>
                        <option value="GOOD">Good</option>
                        <option value="FAIR">Fair</option>
                        <option value="DAMAGED">Damaged</option>
                      </select>
                    </label>

                    <label className="block text-xs font-bold text-[#60708d]">
                      Title (Optional)
                      <input
                        className="input mt-1"
                        placeholder="e.g. Living room wall & ceiling"
                        value={conditionTitle}
                        onChange={(e) => setConditionTitle(e.target.value)}
                      />
                    </label>

                    <label className="block text-xs font-bold text-[#60708d]">
                      Notes (Optional)
                      <textarea
                        rows={2}
                        className="input mt-1"
                        placeholder="Observations, meter reading, key count..."
                        value={conditionNotes}
                        onChange={(e) => setConditionNotes(e.target.value)}
                      />
                    </label>

                    <div>
                      <label className="block text-xs font-bold text-[#60708d]">Photo or Video</label>
                      <input
                        required
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/webm"
                        className="input mt-1 file:mr-3 file:rounded-lg file:border-0 file:bg-[#dde7ff] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#1a42a5]"
                        onChange={(e) => setConditionFile(e.target.files?.[0] || null)}
                      />
                      <p className="mt-1 text-[11px] text-[#60708d]">JPG, PNG, WebP, HEIC or MP4, MOV, WebM (auto-compressed if over 50 MB).</p>
                    </div>

                    <button disabled={busy || !conditionFile} className="btn-primary w-full py-2.5 text-sm font-bold">
                      {busy ? "Uploading…" : "Upload Handover Media"}
                    </button>
                  </form>
                </Card>

                <Card title="Before & After Comparison">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1 rounded-full bg-[#f1f5fa] p-1">
                      <button
                        type="button"
                        onClick={() => setConditionViewMode("compare")}
                        className={`rounded-full px-3 py-1.5 text-xs font-bold ${conditionViewMode === "compare" ? "bg-white text-[#1f6ad8] shadow-xs" : "text-[#60708d]"}`}
                      >
                        Side-by-Side
                      </button>
                      <button
                        type="button"
                        onClick={() => setConditionViewMode("timeline")}
                        className={`rounded-full px-3 py-1.5 text-xs font-bold ${conditionViewMode === "timeline" ? "bg-white text-[#1f6ad8] shadow-xs" : "text-[#60708d]"}`}
                      >
                        Timeline ({filteredConditionItems.length})
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <select
                        className="rounded-xl border border-[#ccd5e4] bg-white px-3 py-1.5 text-xs font-semibold text-[#182133]"
                        value={conditionStageFilter}
                        onChange={(e) => setConditionStageFilter(e.target.value as "ALL" | ConditionStage)}
                      >
                        <option value="ALL">All stages</option>
                        <option value="BEFORE_RENT">Before Move-In</option>
                        <option value="AFTER_RENT">After Move-Out</option>
                      </select>
                      <select
                        className="rounded-xl border border-[#ccd5e4] bg-white px-3 py-1.5 text-xs font-semibold text-[#182133]"
                        value={conditionRoomFilter}
                        onChange={(e) => setConditionRoomFilter(e.target.value)}
                      >
                        <option value="ALL">All rooms</option>
                        {CONDITION_ROOMS.map((room) => (
                          <option key={room} value={room}>
                            {room}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <input
                    type="search"
                    className="input mb-4"
                    placeholder="Search room, title, or notes..."
                    value={conditionSearch}
                    onChange={(e) => setConditionSearch(e.target.value)}
                  />

                  {!filteredConditionItems.length ? (
                    <Empty text="No handover photos or videos yet. Upload move-in or move-out media to compare rooms side by side." />
                  ) : conditionViewMode === "compare" ? (
                    <div className="space-y-5">
                      {groupedConditionRooms.map((group) => (
                        <div key={group.room} className="rounded-2xl border border-[#dbe4f0] bg-[#fcfdff] p-4">
                          <div className="mb-3 flex items-center justify-between border-b border-[#edf2f8] pb-2">
                            <h4 className="text-sm font-bold text-[#182133]">{group.room}</h4>
                            <span className="text-xs font-semibold text-[#60708d]">
                              {group.before.length} before · {group.after.length} after
                            </span>
                          </div>
                          <div className="grid gap-4 md:grid-cols-2">
                            <div>
                              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#1f6ad8]">Before Move-In</p>
                              <div className="space-y-2.5">
                                {group.before.length ? (
                                  group.before.map((item) => (
                                    <div key={item.doc.id} className="rounded-xl border border-[#dbe4f0] bg-white p-3">
                                      <div className="flex items-start justify-between gap-2">
                                        <div>
                                          <p className="text-xs font-bold text-[#182133]">
                                            {item.mediaKind === "VIDEO" ? "🎬" : "📷"} {item.title}
                                          </p>
                                          <p className="mt-0.5 text-[11px] text-[#60708d]">
                                            Rating: <strong>{title(item.rating)}</strong> · {item.sourceDoc.uploadedBy === "TENANT" ? "Uploaded by you" : "Landlord"}
                                          </p>
                                          {item.notes && <p className="mt-1 text-xs text-[#33415c]">{item.notes}</p>}
                                        </div>
                                      </div>
                                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                                        <button type="button" onClick={() => previewConditionMedia(item)} className="rounded-lg bg-[#eff6ff] px-2.5 py-1 text-[11px] font-bold text-[#1f6ad8] hover:bg-[#dbeafe]">
                                          Preview
                                        </button>
                                        <button type="button" onClick={() => downloadConditionMedia(item)} className="rounded-lg border border-[#ccd5e4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#182133] hover:bg-[#f4f7fb]">
                                          Download
                                        </button>
                                        {item.sourceDoc.uploadedBy === "TENANT" && (
                                          <label className="cursor-pointer rounded-lg border border-[#ccd5e4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#182133] hover:bg-[#f4f7fb]">
                                            Replace
                                            <input
                                              type="file"
                                              className="hidden"
                                              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/webm"
                                              onChange={(e) => replaceConditionMedia(item, e.target.files?.[0] || null)}
                                            />
                                          </label>
                                        )}
                                      </div>
                                    </div>
                                  ))
                                ) : (
                                  <p className="rounded-xl border border-dashed border-[#ccd5e4] p-3 text-xs text-[#60708d]">No move-in media yet.</p>
                                )}
                              </div>
                            </div>
                            <div>
                              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#0f8a73]">After Move-Out</p>
                              <div className="space-y-2.5">
                                {group.after.length ? (
                                  group.after.map((item) => (
                                    <div key={item.doc.id} className="rounded-xl border border-[#dbe4f0] bg-white p-3">
                                      <div className="flex items-start justify-between gap-2">
                                        <div>
                                          <p className="text-xs font-bold text-[#182133]">
                                            {item.mediaKind === "VIDEO" ? "🎬" : "📷"} {item.title}
                                          </p>
                                          <p className="mt-0.5 text-[11px] text-[#60708d]">
                                            Rating: <strong>{title(item.rating)}</strong> · {item.sourceDoc.uploadedBy === "TENANT" ? "Uploaded by you" : "Landlord"}
                                          </p>
                                          {item.notes && <p className="mt-1 text-xs text-[#33415c]">{item.notes}</p>}
                                        </div>
                                      </div>
                                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                                        <button type="button" onClick={() => previewConditionMedia(item)} className="rounded-lg bg-[#eff6ff] px-2.5 py-1 text-[11px] font-bold text-[#1f6ad8] hover:bg-[#dbeafe]">
                                          Preview
                                        </button>
                                        <button type="button" onClick={() => downloadConditionMedia(item)} className="rounded-lg border border-[#ccd5e4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#182133] hover:bg-[#f4f7fb]">
                                          Download
                                        </button>
                                        {item.sourceDoc.uploadedBy === "TENANT" && (
                                          <label className="cursor-pointer rounded-lg border border-[#ccd5e4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#182133] hover:bg-[#f4f7fb]">
                                            Replace
                                            <input
                                              type="file"
                                              className="hidden"
                                              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/webm"
                                              onChange={(e) => replaceConditionMedia(item, e.target.files?.[0] || null)}
                                            />
                                          </label>
                                        )}
                                      </div>
                                    </div>
                                  ))
                                ) : (
                                  <p className="rounded-xl border border-dashed border-[#ccd5e4] p-3 text-xs text-[#60708d]">No move-out media yet.</p>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredConditionItems.map((item) => (
                        <div key={item.doc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dbe4f0] bg-white p-3.5">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${item.stage === "BEFORE_RENT" ? "bg-[#eff6ff] text-[#1f6ad8]" : "bg-[#ecfdf5] text-[#047857]"}`}>
                                {item.stage === "BEFORE_RENT" ? "Before Move-In" : "After Move-Out"}
                              </span>
                              <span className="text-xs font-bold text-[#60708d]">{item.room}</span>
                            </div>
                            <p className="mt-1 text-sm font-bold text-[#182133]">
                              {item.mediaKind === "VIDEO" ? "🎬" : "📷"} {item.title}
                            </p>
                            {item.notes && <p className="mt-0.5 text-xs text-[#60708d]">{item.notes}</p>}
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => previewConditionMedia(item)} className="rounded-lg bg-[#eff6ff] px-3 py-1.5 text-xs font-bold text-[#1f6ad8]">
                              Preview
                            </button>
                            <button type="button" onClick={() => downloadConditionMedia(item)} className="rounded-lg border border-[#ccd5e4] bg-white px-3 py-1.5 text-xs font-semibold text-[#182133]">
                              Download
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              {mediaLightbox?.tenancy === currentTenancy && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4" role="dialog" aria-modal="true">
                  <div className="w-full max-w-3xl overflow-hidden rounded-3xl bg-white shadow-2xl">
                    <div className="flex items-center justify-between border-b border-[#edf2f8] px-5 py-3.5">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-[#1f6ad8]">
                          {mediaLightbox.item.stage === "BEFORE_RENT" ? "Before Move-In" : "After Move-Out"} · {mediaLightbox.item.room}
                        </p>
                        <h3 className="text-base font-bold text-[#182133]">{mediaLightbox.item.title}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMediaLightbox(null)}
                        className="rounded-full px-3 py-1.5 text-sm font-bold text-[#60708d] hover:bg-[#f1f5fa]"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex max-h-[70vh] items-center justify-center bg-slate-950 p-2">
                      {mediaLightbox.item.mediaKind === "VIDEO" ? (
                        <video src={mediaLightbox.url} controls autoPlay playsInline className="max-h-[65vh] w-full rounded-xl" />
                      ) : (
                        <img src={mediaLightbox.url} alt={mediaLightbox.item.title} className="max-h-[65vh] max-w-full rounded-xl object-contain" />
                      )}
                    </div>
                    {mediaLightbox.item.notes && (
                      <p className="border-t border-[#edf2f8] bg-[#fcfdff] px-5 py-3 text-xs text-[#33415c]">
                        {mediaLightbox.item.notes}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "documents" && (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Card title="Document vault">
                <p className="mb-4 rounded-xl border border-[#c7d7f5] bg-[#f0f6ff] px-4 py-3 text-xs leading-5 text-[#33415c]">
                  Landlord files are read-only. Files you upload are shared only with the manager of this tenancy and can be replaced here.
                </p>
                {missingMandatoryKyc.length > 0 && (
                  <div className="mb-4 rounded-xl border border-[#f5d9aa] bg-[#fff8eb] px-4 py-3 text-xs text-[#82530c]">
                    <b className="font-bold">Missing mandatory KYC documents:</b>{" "}
                    {missingMandatoryKyc.map((m) => m.label).join(", ")}
                  </div>
                )}
                {progress > 0 && (
                  <div className="mb-4">
                    <div className="mb-1 flex justify-between text-xs font-semibold text-[#182133]">
                      <span>Secure upload</span>
                      <span>{progress}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[#e7eef8]">
                      <div className="h-full bg-[#2151c5] transition-all" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                )}
                {regularDocuments.length > 0 && (
                  <div className="mb-2 grid gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                    <label className="text-sm font-semibold text-[#33415c]">
                      Search documents
                      <input type="search" className="input mt-1.5" value={documentQuery} onChange={(event) => setDocumentQuery(event.target.value)} placeholder="Name or category" />
                    </label>
                    <label className="text-sm font-semibold text-[#33415c]">
                      Uploaded by
                      <select className="input mt-1.5" value={documentFilter} onChange={(event) => setDocumentFilter(event.target.value as typeof documentFilter)}>
                        <option value="all">Everyone</option>
                        <option value="shared">Landlord</option>
                        <option value="uploaded">You</option>
                      </select>
                    </label>
                  </div>
                )}
                {visibleDocuments.length ? (
                  visibleDocuments.map((x) => (
                    <div key={x.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ccd5e4] py-4 last:border-b-0">
                      <button onClick={() => openDoc(x.id)} className="min-w-0 flex-1 text-left">
                        <b className="font-bold text-[#182133]">{x.title}</b>
                        <small className="block truncate text-xs text-[#60708d]">
                          {title(x.category)} · {x.fileName} · revision {x.revision || 1}
                        </small>
                        <small className="mt-1 block text-xs text-[#60708d]">
                          <span className={`mr-1.5 inline-flex rounded-full px-2 py-0.5 font-semibold ${x.uploadedBy === "TENANT" ? "bg-[#dde7ff] text-[#1a43a7]" : "bg-[#e7eef8] text-[#33415c]"}`}>
                            {x.uploadedBy === "TENANT" ? "Uploaded by you" : "Shared by landlord"}
                          </span>
                          {x.expiresOn ? ` · expires ${x.expiresOn}` : ""}
                        </small>
                      </button>
                      <div className="flex gap-2">
                        <button
                          onClick={() => openDoc(x.id)}
                          className="rounded-[12px] border border-[#ccd5e4] bg-white px-3 py-1.5 text-xs font-semibold text-[#182133] transition hover:bg-[#f4f7fb]"
                        >
                          Preview
                        </button>
                        {x.uploadedBy === "TENANT" && (
                          <label className="cursor-pointer rounded-[12px] border border-[#ccd5e4] bg-white px-3 py-1.5 text-xs font-semibold text-[#182133] transition hover:bg-[#f4f7fb]">
                            Replace
                            <input
                              type="file"
                              className="hidden"
                              accept="application/pdf,image/jpeg,image/png,image/webp"
                              onChange={(e) => replaceDoc(x.id, e.target.files?.[0] || null)}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <Empty text={regularDocuments.length ? "No documents match your filters." : "No documents have been added to this tenancy."} />
                )}
              </Card>
              <Card title="Upload a document">
                <form onSubmit={uploadDoc} className="space-y-3.5">
                  <input
                    required
                    className="input"
                    placeholder="Document title"
                    value={vault.title}
                    onChange={(e) => setVault({ ...vault, title: e.target.value })}
                  />
                  <select className="input" value={vault.category} onChange={(e) => setVault({ ...vault, category: e.target.value })}>
                    <option value="IDENTITY_PAN">PAN card</option>
                    <option value="IDENTITY_AADHAAR">Aadhaar card</option>
                    <option value="ADDRESS_PROOF">Address proof</option>
                    <option value="PAYMENT">Payment or receipt</option>
                    <option value="OTHER">Other document</option>
                  </select>
                  <input
                    required
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    className="input file:mr-3 file:rounded-lg file:border-0 file:bg-[#dde7ff] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#1a42a5]"
                    onChange={(e) => setVaultFile(e.target.files?.[0] || null)}
                  />
                  <p className="text-xs text-[#60708d]">PDF, JPG, PNG or WebP · maximum 10 MB.</p>
                  <button disabled={busy} className="btn-primary w-full">
                    {busy ? `Uploading ${progress}%` : "Upload securely"}
                  </button>
                </form>
              </Card>
            </div>
          )}

          {tab === "lease" && (
            <div className="grid items-start gap-5 xl:grid-cols-2">
              <Card title="Lease details">
                {d.leases.length ? (
                  d.leases.map((x) => (
                    <div key={x.id} className="border-b border-[#ccd5e4] py-3 last:border-b-0">
                      <b className="font-bold text-[#182133]">{x.title}</b>
                      <p className="mt-1 text-sm text-[#60708d]">
                        {[x.leaseStartOn && `Starts ${formatTenantDate(x.leaseStartOn)}`, x.leaseEndOn && `Ends ${formatTenantDate(x.leaseEndOn)}`, x.status && title(x.status)].filter(Boolean).join(" · ")}
                      </p>
                      <button
                        onClick={() => openLease(x.id)}
                        className="mt-3 rounded-[12px] border border-[#ccd5e4] bg-white px-4 py-2 text-xs font-semibold text-[#182133] shadow-sm transition hover:bg-[#f4f7fb]"
                      >
                        Review agreement
                      </button>
                      {x.acknowledgedAt ? (
                        <p className="mt-2 text-xs font-semibold text-[#096352]">
                          Acknowledged {new Date(x.acknowledgedAt).toLocaleDateString()}
                        </p>
                      ) : (
                        x.acknowledgementRequired !== false && (
                          <button
                            disabled={busy}
                            onClick={() => acknowledgeLease(x.id)}
                            className="ml-2 mt-3 rounded-[12px] bg-[#2151c5] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1a43a7]"
                          >
                            Acknowledge agreement
                          </button>
                        )
                      )}
                    </div>
                  ))
                ) : (
                  <Empty text="No lease details shared." />
                )}
              </Card>
              <Card title="Security deposit">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-[#60708d]">Current balance</span>
                  <b className="text-lg font-bold text-[#182133]">{d.deposit ? money(balance) : "Not recorded"}</b>
                </div>
                {d.depositEntries.map((x) => (
                  <div key={x.id} className="mt-3 flex justify-between border-t border-[#ccd5e4]/50 pt-3 text-xs">
                    <span>
                      <b className="text-[#182133]">{title(x.entryType)}</b>
                      <small className="block text-[#60708d]">{[formatTenantDate(x.occurredOn), x.description].filter(Boolean).join(" · ")}</small>
                    </span>
                    <b className="text-[#182133]">{money(x.amountPaise)}</b>
                  </div>
                ))}
              </Card>
            </div>
          )}

          {tab === "updates" && <Card title="Tenancy updates"><TenantUpdates updates={updates} /></Card>}

          {tab === "profile" && (
            <div className="grid items-start gap-5 xl:grid-cols-2">
              <Card title="Your profile">
                {profileError && <p role="alert" className="mb-4 rounded-xl bg-[#fff3db] p-3 text-sm text-[#7a4d09]">Your profile couldn’t load. Refresh the page before editing your details.</p>}
                <fieldset disabled={profileError}>
                  <form onSubmit={saveProfile} className="space-y-3.5">
                    <label className="block text-sm font-semibold text-[#182133]">
                      Registered email
                      <input
                        type="email"
                        readOnly
                        className="input mt-1 bg-[#f4f7fb] text-[#60708d]"
                        value={d.tenantEmail}
                      />
                    </label>
                    <label className="block text-sm font-semibold text-[#182133]">
                      Full name
                      <input
                        required
                        className="input mt-1"
                        value={profile.profile.fullName}
                        onChange={(e) => setProfile({ ...profile, profile: { ...profile.profile, fullName: e.target.value } })}
                      />
                    </label>
                    <label className="block text-sm font-semibold text-[#182133]">
                      Phone
                      <input
                        type="tel"
                        className="input mt-1"
                        value={profile.profile.phone || ""}
                        onChange={(e) => setProfile({ ...profile, profile: { ...profile.profile, phone: e.target.value } })}
                      />
                    </label>
                    <label className="block text-sm font-semibold text-[#182133]">
                      Emergency contact
                      <input
                        className="input mt-1"
                        value={profile.profile.emergencyContactName || ""}
                        onChange={(e) =>
                          setProfile({ ...profile, profile: { ...profile.profile, emergencyContactName: e.target.value } })
                        }
                      />
                    </label>
                    <label className="block text-sm font-semibold text-[#182133]">
                      Emergency phone
                      <input
                        type="tel"
                        className="input mt-1"
                        value={profile.profile.emergencyContactPhone || ""}
                        onChange={(e) =>
                          setProfile({ ...profile, profile: { ...profile.profile, emergencyContactPhone: e.target.value } })
                        }
                      />
                    </label>
                    <button disabled={busy} className="btn-primary w-full">
                      Save profile
                    </button>
                  </form>
                </fieldset>
              </Card>
              <Card title="Household members">
                <form onSubmit={addMember} className="grid gap-3 sm:grid-cols-2">
                  <input
                    required
                    className="input"
                    placeholder="Member name"
                    value={member.name}
                    onChange={(e) => setMember({ ...member, name: e.target.value })}
                  />
                  <select className="input" value={member.relationship} onChange={(e) => setMember({ ...member, relationship: e.target.value })}>
                    <option value="FAMILY">Family</option>
                    <option value="SPOUSE">Spouse</option>
                    <option value="CHILD">Child</option>
                    <option value="ROOMMATE">Roommate</option>
                    <option value="OTHER">Other</option>
                  </select>
                  <input
                    className="input"
                    placeholder="Phone (optional)"
                    value={member.phone}
                    onChange={(e) => setMember({ ...member, phone: e.target.value })}
                  />
                  <input
                    type="email"
                    className="input"
                    placeholder="Email (optional)"
                    value={member.email}
                    onChange={(e) => setMember({ ...member, email: e.target.value })}
                  />
                  <button disabled={busy || profileError} className="btn-primary sm:col-span-2">
                    Add member
                  </button>
                </form>
                <div className="mt-4">
                  {profile.household
                    .filter((x) => x.rentId === d.rentId)
                    .map((x) => (
                      <div key={x.id} className="flex justify-between border-t border-[#ccd5e4]/50 py-3 text-xs">
                        <span>
                          <b className="text-[#182133]">{x.name}</b>
                          <small className="block text-[#60708d]">
                            {title(x.relationship)}
                            {x.phone ? ` · ${x.phone}` : ""}
                          </small>
                        </span>
                        <button disabled={busy || profileError} onClick={() => removeMember(x.id)} className="font-semibold text-[#c53b27] hover:underline">
                          Remove
                        </button>
                      </div>
                    ))}
                </div>
                <div className="mt-5 border-t border-[#ccd5e4] pt-5">
                  <h3 className="text-sm font-bold text-[#182133]">Sessions</h3>
                  <p className="mt-1 text-xs text-[#60708d]">You are signed in on this device as {d.tenantEmail}.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={logout}
                      className="rounded-[12px] border border-[#ccd5e4] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#182133] shadow-sm transition hover:bg-[#f4f7fb]"
                    >
                      Sign out here
                    </button>
                    <button
                      onClick={logoutEverywhere}
                      className="rounded-[12px] border border-[#f8c8c2] bg-[#fee4e1] px-3.5 py-1.5 text-xs font-semibold text-[#9b2a1a] transition hover:bg-[#fcd2cc]"
                    >
                      Sign out everywhere
                    </button>
                  </div>
                </div>
              </Card>
            </div>
          )}
      </div>
    </TenantWorkspace>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl border border-[#d7e0ec] bg-white p-4 shadow-[var(--rm-shadow)] sm:p-5">
      <h2 className="mb-4 text-lg font-semibold tracking-tight text-[#182133]">{title}</h2>
      {children}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="my-3 rounded-[14px] bg-[#e7eef8] p-4 text-xs font-medium text-[#60708d]">{text}</p>
}

function Message({ text, actions }: { text: string; actions?: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f7fb] p-6 text-[#182133]">
      <div className="max-w-md rounded-[20px] border border-[#ccd5e4] bg-white p-8 text-center shadow-sm">
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#2151c5] text-lg font-bold text-white shadow-sm">
          R
        </span>
        <b className="mt-3 block text-2xl font-bold tracking-tight text-[#182133]">Rentomatic</b>
        <p role="status" className="mt-2 text-sm text-[#60708d]">{text}</p>
        {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
    </main>
  )
}

function fileData(file: File) {
  return new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = no
    r.readAsDataURL(file)
  })
}
