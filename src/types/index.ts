import { Database } from '@/lib/database.types'

export type Product = Database['public']['Tables']['products']['Row']
export type Profile = Database['public']['Tables']['profiles']['Row']
export type Order = Database['public']['Tables']['orders']['Row']
export type OrderItem = Database['public']['Tables']['order_items']['Row']

export interface CartItem {
  product: Product
  quantity: number
}

export interface OrderWithItems extends Order {
  order_items: (OrderItem & { product: Product })[]
}

export interface CreateOrderRequest {
  items: {
    product_id: string
    quantity: number
  }[]
}

export interface CreateOrderResponse {
  success: boolean
  order: {
    id: string
    total_price: number
    status: string
    created_at: string
  }
  error?: string
}
