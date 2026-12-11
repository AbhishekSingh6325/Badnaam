export type PortionKey = "half" | "medium" | "full" | "single";
export type FoodType = "veg" | "nonveg";

export interface MenuItem {
  id: number;
  name: string;
  foodType: FoodType;
  hasHalf: boolean;
  halfPrice: number | null;
  hasMedium: boolean;
  mediumPrice: number | null;
  fullPrice: number;
  category: string;
  available: boolean;
}

export interface OrderLineItem {
  id: number;
  name: string;
  portion: string;
  price: number;
  qty: number;
}

export type OrderStatus = "pending" | "preparing" | "served" | "rejected";

export interface TableOrder {
  orderId: string;
  tableNo: number;
  items: OrderLineItem[];
  amount: number;
  status: OrderStatus;
  source?: "qr" | "waiter" | "manual";
  createdAt: string;
}

export interface TableState {
  tableNo: number;
  status: "free" | "occupied";
  bookedBy?: "qr" | "waiter" | "manual" | null;
  pinActive: boolean;
  pin: string | null;
  sessionId: string | null;
  orders: TableOrder[];
  total: number;
}

export interface GeoSettings {
  enabled: boolean;
  configured: boolean;
  maxDistanceMeters: number;
}

export interface FinalBillLine {
  name: string;
  portion: string;
  rate: number;
  qty: number;
  amount: number;
}

export interface SettledBill {
  billId: string;
  tableNo: number;
  items?: FinalBillLine[];
  subtotal?: number;
  discountType?: "flat" | "percent";
  discountValue?: number;
  discountAmount?: number;
  paymentMode?: string;
  total: number;
  ordersCount: number;
  itemsSummary?: string;
  settledDate: string;
  settledAt: string;
}

export interface ExpenseEntry {
  id: string;
  type: "salary" | "expense";
  category: string;
  title: string;
  amount: number;
  date: string;
  createdAt: string;
}

export interface AccountsSummary {
  selectedDate: string;
  todayStr: string;
  runningTotal: number;
  dateStats: {
    settledSales: number;
    runningSales: number;
    totalRevenue: number;
    salaryTotal: number;
    expenseTotal: number;
    totalOutflow: number;
    netProfit: number;
    bills: SettledBill[];
    expenses: ExpenseEntry[];
  };
  overallStats: {
    settledSales: number;
    runningSales: number;
    totalRevenue: number;
    salaryTotal: number;
    expenseTotal: number;
    totalOutflow: number;
    netProfit: number;
  };
  recentBills: SettledBill[];
  allExpenses: ExpenseEntry[];
}

export interface WaiterSession {
  id: string;
  deviceId: string;
  label: string;
  pin: string;
  generatedAt: string;
  verified: boolean;
}
