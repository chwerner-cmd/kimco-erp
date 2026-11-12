using System.ComponentModel.DataAnnotations;
using Kimco.Api.Auth;
using Kimco.Domain.Common;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>KIMCO's own billing and bank data, printed on quotes and reports so clients can register us as a supplier.</summary>
[ApiController]
[Route("api/company")]
public class CompanyController(KimcoDbContext db) : ControllerBase
{
    public record CompanyDto(string LegalName, string? TradeName, string? TaxId, string? Activity, string? Address, string? City,
        string? Phone, string? Email, string? Website, string? BillingEmail,
        string? BankName, string? AccountType, string? AccountNumber, string? AccountHolder, string? AccountHolderTaxId,
        string? PaymentEmail, string? PaymentTerms, bool ShowOnQuotes, DateTime? UpdatedAt);

    public record SaveCompanyRequest(
        [Required, MaxLength(200)] string LegalName,
        [MaxLength(120)] string? TradeName,
        [MaxLength(20)] string? TaxId,
        [MaxLength(200)] string? Activity,
        [MaxLength(250)] string? Address,
        [MaxLength(80)] string? City,
        [MaxLength(40)] string? Phone,
        [MaxLength(200), EmailAddress] string? Email,
        [MaxLength(200)] string? Website,
        [MaxLength(200), EmailAddress] string? BillingEmail,
        [MaxLength(80)] string? BankName,
        [MaxLength(40)] string? AccountType,
        [MaxLength(40)] string? AccountNumber,
        [MaxLength(200)] string? AccountHolder,
        [MaxLength(20)] string? AccountHolderTaxId,
        [MaxLength(200), EmailAddress] string? PaymentEmail,
        [MaxLength(500)] string? PaymentTerms,
        bool ShowOnQuotes);

    /// <summary>Any signed-in user can read it: quotes and reports print it.</summary>
    [HttpGet]
    [Authorize]
    public async Task<CompanyDto> Get() => await db.Company.AsNoTracking().FirstOrDefaultAsync() is { } c
        ? ToDto(c) : ToDto(Defaults(), saved: false);

    [HttpPut]
    [HasPermission(Permissions.CompanyManage)]
    public async Task<CompanyDto> Save(SaveCompanyRequest r)
    {
        var c = await db.Company.FirstOrDefaultAsync();
        if (c is null) db.Company.Add(c = new CompanyProfile());
        else c.UpdatedAt = DateTime.UtcNow;
        c.LegalName = r.LegalName.Trim();
        c.TradeName = r.TradeName.Clean();
        c.TaxId = r.TaxId.Clean();
        c.Activity = r.Activity.Clean();
        c.Address = r.Address.Clean();
        c.City = r.City.Clean();
        c.Phone = r.Phone.Clean();
        c.Email = r.Email.Clean();
        c.Website = r.Website.Clean();
        c.BillingEmail = r.BillingEmail.Clean();
        c.BankName = r.BankName.Clean();
        c.AccountType = r.AccountType.Clean();
        c.AccountNumber = r.AccountNumber.Clean();
        c.AccountHolder = r.AccountHolder.Clean();
        c.AccountHolderTaxId = r.AccountHolderTaxId.Clean();
        c.PaymentEmail = r.PaymentEmail.Clean();
        c.PaymentTerms = r.PaymentTerms.Clean();
        c.ShowOnQuotes = r.ShowOnQuotes;
        await db.SaveChangesAsync();
        return ToDto(c);
    }

    // What quotes printed before this module existed.
    private static CompanyProfile Defaults() => new() { LegalName = "KIMCO", Website = "www.kimco.cl", Email = "contacto@kimco.cl" };

    private static CompanyDto ToDto(CompanyProfile c, bool saved = true) => new(c.LegalName, c.TradeName, c.TaxId, c.Activity, c.Address, c.City,
        c.Phone, c.Email, c.Website, c.BillingEmail, c.BankName, c.AccountType, c.AccountNumber, c.AccountHolder,
        c.AccountHolderTaxId, c.PaymentEmail, c.PaymentTerms, c.ShowOnQuotes, saved ? c.UpdatedAt ?? c.CreatedAt : null);
}
