namespace Kimco.Domain.Common;

/// <summary>
/// KIMCO's own data (a single row): shown on quotes and reports so clients can register KIMCO as a supplier and pay.
/// </summary>
public class CompanyProfile : Entity
{
    // Billing / supplier registration
    public string LegalName { get; set; } = "";
    public string? TradeName { get; set; }
    public string? TaxId { get; set; }
    /// <summary>Giro (business activity) as registered with the SII.</summary>
    public string? Activity { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Website { get; set; }
    /// <summary>Where clients send purchase orders and invoices are requested.</summary>
    public string? BillingEmail { get; set; }

    // Bank transfer
    public string? BankName { get; set; }
    public string? AccountType { get; set; }
    public string? AccountNumber { get; set; }
    public string? AccountHolder { get; set; }
    public string? AccountHolderTaxId { get; set; }
    /// <summary>Where clients send the payment receipt.</summary>
    public string? PaymentEmail { get; set; }

    /// <summary>Default payment terms printed on quotes, e.g. "30 días desde la factura".</summary>
    public string? PaymentTerms { get; set; }
    /// <summary>Show billing and bank data on printed quotes.</summary>
    public bool ShowOnQuotes { get; set; } = true;
}
