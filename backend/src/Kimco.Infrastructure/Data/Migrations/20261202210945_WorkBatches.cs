using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kimco.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class WorkBatches : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "WorkBatchId",
                table: "WheelRecords",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "WorkBatchId",
                table: "Invoices",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "WorkBatches",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    QuoteId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Number = table.Column<int>(type: "int", nullable: false),
                    DoneAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    DoneById = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Notes = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    Subtotal = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Tax = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Total = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Wheels = table.Column<int>(type: "int", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkBatches", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WorkBatches_Quotes_QuoteId",
                        column: x => x.QuoteId,
                        principalTable: "Quotes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "WorkBatchLines",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    WorkBatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    QuoteLineId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    LineTotal = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkBatchLines", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WorkBatchLines_QuoteLines_QuoteLineId",
                        column: x => x.QuoteLineId,
                        principalTable: "QuoteLines",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_WorkBatchLines_WorkBatches_WorkBatchId",
                        column: x => x.WorkBatchId,
                        principalTable: "WorkBatches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "WorkBatchMaterials",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    WorkBatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SortOrder = table.Column<int>(type: "int", nullable: false),
                    Description = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Unit = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WorkBatchMaterials", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WorkBatchMaterials_WorkBatches_WorkBatchId",
                        column: x => x.WorkBatchId,
                        principalTable: "WorkBatches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_WheelRecords_WorkBatchId",
                table: "WheelRecords",
                column: "WorkBatchId");

            migrationBuilder.CreateIndex(
                name: "IX_Invoices_WorkBatchId",
                table: "Invoices",
                column: "WorkBatchId");

            migrationBuilder.CreateIndex(
                name: "IX_WorkBatches_QuoteId_Number",
                table: "WorkBatches",
                columns: new[] { "QuoteId", "Number" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_WorkBatchLines_QuoteLineId",
                table: "WorkBatchLines",
                column: "QuoteLineId");

            migrationBuilder.CreateIndex(
                name: "IX_WorkBatchLines_WorkBatchId",
                table: "WorkBatchLines",
                column: "WorkBatchId");

            migrationBuilder.CreateIndex(
                name: "IX_WorkBatchMaterials_WorkBatchId",
                table: "WorkBatchMaterials",
                column: "WorkBatchId");

            migrationBuilder.AddForeignKey(
                name: "FK_Invoices_WorkBatches_WorkBatchId",
                table: "Invoices",
                column: "WorkBatchId",
                principalTable: "WorkBatches",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_WheelRecords_WorkBatches_WorkBatchId",
                table: "WheelRecords",
                column: "WorkBatchId",
                principalTable: "WorkBatches",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Invoices_WorkBatches_WorkBatchId",
                table: "Invoices");

            migrationBuilder.DropForeignKey(
                name: "FK_WheelRecords_WorkBatches_WorkBatchId",
                table: "WheelRecords");

            migrationBuilder.DropTable(
                name: "WorkBatchLines");

            migrationBuilder.DropTable(
                name: "WorkBatchMaterials");

            migrationBuilder.DropTable(
                name: "WorkBatches");

            migrationBuilder.DropIndex(
                name: "IX_WheelRecords_WorkBatchId",
                table: "WheelRecords");

            migrationBuilder.DropIndex(
                name: "IX_Invoices_WorkBatchId",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "WorkBatchId",
                table: "WheelRecords");

            migrationBuilder.DropColumn(
                name: "WorkBatchId",
                table: "Invoices");
        }
    }
}
