namespace Kimco.Domain.Sales;

/// <summary>Quote arithmetic in Chilean pesos: amounts are rounded to whole pesos, VAT applied on the net subtotal.</summary>
public static class QuoteMath
{
    public const decimal DefaultTaxRate = 0.19m;

    public static QuoteLine LineFrom(Product p, decimal quantity, decimal discountPercent, int sortOrder) => new()
    {
        ProductId = p.Id,
        Product = p,
        Description = p.Name,
        Quantity = quantity,
        Unit = p.Unit,
        UnitPrice = p.UnitPrice,
        DiscountPercent = discountPercent,
        SortOrder = sortOrder,
    };

    /// <summary>Recomputes line totals, wheel counts and the quote totals. Call after any change to the lines.</summary>
    public static void Recalculate(Quote q, decimal taxRate)
    {
        foreach (var l in q.Lines)
        {
            l.LineTotal = Math.Round(l.Quantity * l.UnitPrice * (1 - l.DiscountPercent / 100m), 0, MidpointRounding.AwayFromZero);
            l.Wheels = l.Product is { CountsWheels: true } p ? (int)Math.Round(l.Quantity * Math.Max(1, p.WheelsPerUnit)) : 0;
        }
        q.Subtotal = q.Lines.Sum(l => l.LineTotal);
        q.TaxRate = taxRate;
        q.Tax = Math.Round(q.Subtotal * taxRate, 0, MidpointRounding.AwayFromZero);
        q.Total = q.Subtotal + q.Tax;
        q.ExpectedWheels = q.Lines.Sum(l => l.Wheels);
    }

    /// <summary>Computes the final amounts from each line's FinalQuantity (same prices, discounts and tax rate).</summary>
    public static void RecalculateFinal(Quote q)
    {
        foreach (var l in q.Lines)
        {
            var qty = l.FinalQuantity ?? l.Quantity;
            l.FinalLineTotal = Math.Round(qty * l.UnitPrice * (1 - l.DiscountPercent / 100m), 0, MidpointRounding.AwayFromZero);
        }
        q.FinalSubtotal = q.Lines.Sum(l => l.FinalLineTotal ?? 0);
        q.FinalTax = Math.Round(q.FinalSubtotal.Value * q.TaxRate, 0, MidpointRounding.AwayFromZero);
        q.FinalTotal = q.FinalSubtotal + q.FinalTax;
    }

    /// <summary>Normalizes a Chilean plate for storage and search: "kx-rt 21" → "KXRT21".</summary>
    public static string NormalizePlate(string plate) =>
        new string(plate.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
}
