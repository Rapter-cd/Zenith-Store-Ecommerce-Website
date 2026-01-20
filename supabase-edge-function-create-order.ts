// Supabase Edge Function: create-order
// To deploy: supabase functions deploy create-order

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

interface CartItem {
  product_id: string;
  quantity: number;
}

interface RequestBody {
  items: CartItem[];
}

Deno.serve(async (req) => {
  // CORS headers
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // Create Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, supabaseKey)

    // Get the authorization header
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify the JWT token and get user
    const token = authHeader.replace('Bearer ', '')
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Invalid token' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Parse request body
    const body: RequestBody = await req.json()
    const { items } = body

    if (!items || !Array.isArray(items) || items.length === 0) {
      return new Response(
        JSON.stringify({ error: 'Invalid or empty items array' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Validate items
    for (const item of items) {
      if (!item.product_id || !item.quantity || item.quantity <= 0) {
        return new Response(
          JSON.stringify({ error: 'Invalid item data' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    // Start transaction
    const { data: products, error: productsError } = await supabase
      .from('products')
      .select('id, price, stock_quantity, name')
      .in('id', items.map(item => item.product_id))

    if (productsError) {
      return new Response(
        JSON.stringify({ error: 'Failed to fetch products' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (products.length !== items.length) {
      return new Response(
        JSON.stringify({ error: 'Some products not found' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check stock and calculate total
    let totalPrice = 0
    const orderItems: any[] = []
    const stockUpdates: any[] = []

    for (const item of items) {
      const product = products.find(p => p.id === item.product_id)
      if (!product) {
        return new Response(
          JSON.stringify({ error: `Product ${item.product_id} not found` }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      if (product.stock_quantity < item.quantity) {
        return new Response(
          JSON.stringify({ error: `Insufficient stock for ${product.name}` }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const itemTotal = parseFloat(product.price) * item.quantity
      totalPrice += itemTotal

      orderItems.push({
        product_id: item.product_id,
        quantity: item.quantity,
        price: product.price
      })

      stockUpdates.push({
        id: product.id,
        stock_quantity: product.stock_quantity - item.quantity
      })
    }

    // Create the order
    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({
        user_id: user.id,
        total_price: totalPrice,
        status: 'Pending'
      })
      .select()
      .single()

    if (orderError) {
      return new Response(
        JSON.stringify({ error: 'Failed to create order' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create order items
    const orderItemsWithOrderId = orderItems.map(item => ({
      ...item,
      order_id: order.id
    }))

    const { error: orderItemsError } = await supabase
      .from('order_items')
      .insert(orderItemsWithOrderId)

    if (orderItemsError) {
      // Rollback: delete the order
      await supabase.from('orders').delete().eq('id', order.id)
      return new Response(
        JSON.stringify({ error: 'Failed to create order items' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Update stock quantities
    for (const update of stockUpdates) {
      const { error: stockError } = await supabase
        .from('products')
        .update({ stock_quantity: update.stock_quantity })
        .eq('id', update.id)

      if (stockError) {
        console.error('Failed to update stock for product:', update.id, stockError)
        // Note: In a real application, you might want to implement more sophisticated
        // rollback logic here, but for simplicity, we'll continue
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        order: {
          id: order.id,
          total_price: totalPrice,
          status: order.status,
          created_at: order.created_at
        }
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Error creating order:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
