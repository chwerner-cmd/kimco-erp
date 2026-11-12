using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kimco.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class JobFlow : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "CustomerDocFileId",
                table: "Quotes",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CustomerDocNumber",
                table: "Quotes",
                type: "nvarchar(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CustomerDocType",
                table: "Quotes",
                type: "nvarchar(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "FinalSubtotal",
                table: "Quotes",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "FinalTax",
                table: "Quotes",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "FinalTotal",
                table: "Quotes",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Fulfillment",
                table: "Quotes",
                type: "nvarchar(32)",
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "StatusReason",
                table: "Quotes",
                type: "nvarchar(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "WorkDoneAt",
                table: "Quotes",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "WorkDoneById",
                table: "Quotes",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "WorkNotes",
                table: "Quotes",
                type: "nvarchar(4000)",
                maxLength: 4000,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "FinalLineTotal",
                table: "QuoteLines",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "FinalQuantity",
                table: "QuoteLines",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "QuoteMaterials",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    QuoteId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SortOrder = table.Column<int>(type: "int", nullable: false),
                    Description = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Unit = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_QuoteMaterials", x => x.Id);
                    table.ForeignKey(
                        name: "FK_QuoteMaterials_Quotes_QuoteId",
                        column: x => x.QuoteId,
                        principalTable: "Quotes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_QuoteMaterials_QuoteId",
                table: "QuoteMaterials",
                column: "QuoteId");

            // Jobs that already existed: they were all handled with pickup. Those already delivered or invoiced count
            // as closed by the workshop at the quoted quantities, so they don't fall back to "En taller".
            migrationBuilder.Sql("""
                UPDATE Quotes SET Fulfillment = 'Pickup' WHERE Status IN ('Approved', 'InProgress', 'Completed');
                UPDATE q SET WorkDoneAt = COALESCE(q.CompletedAt, d.FirstOut), FinalSubtotal = q.Subtotal, FinalTax = q.Tax, FinalTotal = q.Total
                FROM Quotes q
                OUTER APPLY (SELECT MIN(m.OccurredAt) AS FirstOut FROM TireMovements m
                             WHERE m.QuoteId = q.Id AND m.Type IN ('DeliveredToClient', 'CollectedAtWorkshop')) d
                WHERE q.Status = 'Completed' OR (q.Status = 'InProgress' AND d.FirstOut IS NOT NULL);
                UPDATE l SET FinalQuantity = l.Quantity, FinalLineTotal = l.LineTotal
                FROM QuoteLines l JOIN Quotes q ON q.Id = l.QuoteId WHERE q.WorkDoneAt IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "QuoteMaterials");

            migrationBuilder.DropColumn(
                name: "CustomerDocFileId",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "CustomerDocNumber",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "CustomerDocType",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "FinalSubtotal",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "FinalTax",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "FinalTotal",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "Fulfillment",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "StatusReason",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "WorkDoneAt",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "WorkDoneById",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "WorkNotes",
                table: "Quotes");

            migrationBuilder.DropColumn(
                name: "FinalLineTotal",
                table: "QuoteLines");

            migrationBuilder.DropColumn(
                name: "FinalQuantity",
                table: "QuoteLines");
        }
    }
}
